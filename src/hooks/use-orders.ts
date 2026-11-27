"use client";

import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { createSearcher } from "@/lib/utils/ranked-search";
import type { Order, OrderItem, Payment } from "@/types/database";

export const orderKeys = {
  all: ["orders"] as const,
  list: (filters?: OrderFilters) =>
    [...orderKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...orderKeys.all, "detail", id] as const,
};

export type OrderFilters = {
  status?: string;
  branch_id?: string;
  date_from?: string;
  date_to?: string;
  search?: string;
  /** Only orders with at least one payment of this method (any status —
   *  refund rows also match by method; acceptable for drill-through). */
  payment_method?: string;
  source?: string;
  /** Only completed sales with money still owing (migration 00094). */
  owing?: boolean;
  /** Only sales rung up by this cashier (the cashier's own daily report). */
  cashier_id?: string;
};

export type OrderWithDetails = Order & {
  order_items: (OrderItem & { products: { name: string } | null })[];
  payments: Payment[];
  profiles: { first_name: string; last_name: string } | null;
  customers: { name: string; phone?: string | null; email?: string | null } | null;
};

/**
 * List-view shape. Carries just enough of each line to name what was sold on
 * the card — the full item rows stay on the detail query.
 */
export type OrderListRow = Order & {
  order_items: { product_name: string; quantity: number }[];
  profiles: { first_name: string; last_name: string } | null;
  customers: { name: string; phone?: string | null } | null;
  /** Every payment on the sale, for the page's cash and MoMo totals. Aliased
      so a payment-method filter, which narrows `payments`, can't narrow this. */
  paid: { method: string; amount: number; status: string }[];
};

const LIST_SELECT =
  "*, order_items(product_name, quantity), paid:payments(method, amount, status), profiles!orders_cashier_id_fkey(first_name, last_name), customers(name, phone)";
const LIST_SELECT_BY_METHOD = `${LIST_SELECT}, payments!inner(method)`;

/** What a person can see on an order card, ranked for type-ahead. */
const orderSearcher = createSearcher<OrderListRow>((o) => [
  // "#F90A2B41" on the receipt is the id's first 8 characters.
  { value: o.id.slice(0, 8), weight: 3, code: true },
  { value: o.id, weight: 1 },
  { value: o.customers?.name, weight: 2 },
  { value: (o.customers as { phone?: string | null } | null)?.phone, phone: true, weight: 2 },
  { value: o.profiles ? `${o.profiles.first_name} ${o.profiles.last_name}` : null, weight: 1.5 },
  { value: o.order_items?.map((i) => i.product_name).join(" · "), weight: 1.5 },
  { value: Number(o.total_amount).toFixed(2), weight: 1 },
  { value: o.status, weight: 0.5 },
]);

/** Everything about the list except the search text. */
function serverFilters(filters?: OrderFilters): Omit<OrderFilters, "search"> {
  const { search: _search, ...rest } = filters ?? {};
  void _search;
  return rest;
}

type Supa = ReturnType<typeof useSupabase>;

/** The list query with every non-search filter applied. */
function listQuery(supabase: Supa, f: Omit<OrderFilters, "search">) {
  const select: string = f.payment_method ? LIST_SELECT_BY_METHOD : LIST_SELECT;
  const query = supabase
    .from("orders")
    .select(select)
    .order("created_at", { ascending: false });
  return applyOrderFilters(query, f);
}

/**
 * The Sales page's filters on any orders query, so an export covers exactly
 * the sales the list shows. A payment-method filter needs the select to embed
 * payments with !inner (the list aliases it; the report adds its own).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyOrderFilters<Q extends { eq: any; gte: any; lte: any; gt: any }>(
  query: Q,
  f: Omit<OrderFilters, "search">,
  paymentColumn = "payments.method"
): Q {
  if (f.status) query = query.eq("status", f.status);
  if (f.branch_id) query = query.eq("branch_id", f.branch_id);
  if (f.date_from) query = query.gte("created_at", f.date_from);
  if (f.date_to) query = query.lte("created_at", `${f.date_to}T23:59:59`);
  if (f.payment_method) query = query.eq(paymentColumn, f.payment_method);
  if (f.source) query = query.eq("source", f.source);
  if (f.cashier_id) query = query.eq("cashier_id", f.cashier_id);
  if (f.owing) query = query.eq("status", "completed").gt("balance_due", 0);
  return query;
}

/** Lowest and highest uuid starting with a hex prefix, for a range lookup. */
function uuidPrefixRange(prefix: string): [string, string] | null {
  const hex = prefix.toLowerCase().replace(/-/g, "");
  if (hex.length < 4 || hex.length > 32 || !/^[0-9a-f]+$/.test(hex)) return null;
  const fmt = (h: string) =>
    `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  return [fmt(hex.padEnd(32, "0")), fmt(hex.padEnd(32, "f"))];
}

/**
 * Orders matching a search that may be OLDER than the newest-200 window the
 * list loads. Looks up the order number (uuid prefix), item names, and
 * customer name/phone on the server, then fetches those orders with the same
 * filters as the list. Runs after a short pause in typing, and only from 2
 * characters, so it never competes with the instant in-browser results.
 */
async function searchOlderOrders(
  supabase: Supa,
  f: Omit<OrderFilters, "search">,
  query: string
): Promise<OrderListRow[]> {
  // The longest word is the most selective one to look up; the full query
  // is applied to whatever comes back.
  const words = query.trim().split(/\s+/).filter(Boolean);
  const key = words.sort((a, b) => b.length - a.length)[0] ?? "";
  if (key.length < 2) return [];
  const safe = key.replace(/[,()%\\*]/g, "");
  if (!safe) return [];

  const ids = new Set<string>();
  const range = uuidPrefixRange(safe);
  const digits = safe.replace(/\D/g, "");

  const lookups: PromiseLike<void>[] = [
    supabase
      .from("order_items")
      .select("order_id")
      .ilike("product_name", `%${safe}%`)
      .limit(300)
      .then(({ data }) => {
        for (const r of data ?? []) ids.add(r.order_id as string);
      }),
    supabase
      .from("customers")
      .select("id")
      .or(
        digits.length >= 3
          ? `name.ilike.%${safe}%,phone.ilike.%${digits}%`
          : `name.ilike.%${safe}%`
      )
      .limit(100)
      .then(async ({ data }) => {
        const customerIds = (data ?? []).map((c) => c.id as string);
        if (customerIds.length === 0) return;
        const { data: rows } = await supabase
          .from("orders")
          .select("id")
          .in("customer_id", customerIds)
          .order("created_at", { ascending: false })
          .limit(200);
        for (const r of rows ?? []) ids.add(r.id as string);
      }),
  ];
  if (range) {
    lookups.push(
      supabase
        .from("orders")
        .select("id")
        .gte("id", range[0])
        .lte("id", range[1])
        .limit(50)
        .then(({ data }) => {
          for (const r of data ?? []) ids.add(r.id as string);
        })
    );
  }
  await Promise.all(lookups);
  if (ids.size === 0) return [];

  const { data, error } = await listQuery(supabase, f)
    .in("id", Array.from(ids).slice(0, 200))
    .limit(200);
  if (error) throw new Error(friendlyErrorMessage(error));
  return data as unknown as OrderListRow[];
}

/**
 * Fetch orders with optional filters.
 *
 * The newest 200 are loaded once per filter set — search is NOT part of that
 * key, so typing never refetches them — and filtered in the browser, ranked
 * matching from the first character. Because older sales sit outside those
 * 200, a server lookup (see searchOlderOrders) joins the results a moment
 * after typing pauses. Before, search only ever saw the newest 200 and
 * re-downloaded them on every keystroke.
 */
export function useOrders(filters?: OrderFilters, options?: { limit?: number }) {
  const limit = options?.limit ?? 200;
  const supabase = useSupabase();
  const f = serverFilters(filters);
  const search = filters?.search?.trim() ?? "";
  const debounced = useDebouncedValue(search, 250);

  const base = useQuery({
    queryKey: limit === 200 ? orderKeys.list(f) : [...orderKeys.list(f), { limit }],
    queryFn: async () => {
      const { data, error } = await listQuery(supabase, f).limit(limit);
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as unknown as OrderListRow[];
    },
  });

  const older = useQuery({
    enabled: debounced.length >= 2,
    queryKey: [...orderKeys.list(f), "search", debounced] as const,
    queryFn: () => searchOlderOrders(supabase, f, debounced),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const data = useMemo(() => {
    if (!base.data) return base.data;
    if (!search) return base.data;
    const merged = new Map<string, OrderListRow>();
    for (const o of base.data) merged.set(o.id, o);
    if (debounced.length >= 2) {
      for (const o of older.data ?? []) if (!merged.has(o.id)) merged.set(o.id, o);
    }
    const all = Array.from(merged.values()).sort((a, b) =>
      a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0
    );
    // A sales history reads newest-first; ranking would scramble the dates.
    return orderSearcher.search(all, search, { keepOrder: true });
  }, [base.data, older.data, search, debounced]);

  return {
    data,
    isLoading: base.isLoading,
    error: base.error,
    /** True while older matches are still being looked up on the server. */
    isSearchingOlder: older.isFetching,
  };
}

/** Local midnight at the start of yesterday: where "recent" sales begin. */
export function startOfYesterday(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toISOString();
}

/**
 * One page of the sales from before yesterday, newest first. Paged on the
 * server so a long history stays quick. id breaks ties, so a sale can't appear
 * on two pages when several share a timestamp.
 */
export function useOlderOrders(branchId: string | undefined, page: number, pageSize: number) {
  const supabase = useSupabase();
  const before = startOfYesterday();
  return useQuery({
    queryKey: [...orderKeys.all, "older", branchId ?? "all", before, page, pageSize] as const,
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select(LIST_SELECT, { count: "exact" })
        .lt("created_at", before)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(page * pageSize, page * pageSize + pageSize - 1);
      if (branchId) q = q.eq("branch_id", branchId);
      const { data, error, count } = await q;
      if (error) throw new Error(friendlyErrorMessage(error));
      return { rows: (data ?? []) as unknown as OrderListRow[], total: count ?? 0 };
    },
    // The current page stays up while the next one loads.
    placeholderData: keepPreviousData,
  });
}

/**
 * Every sale with money still owing, oldest debts included (not limited to
 * the newest-200 window the list loads). Empty, not an error, before
 * migration 00094 adds the balance column.
 */
export function useOwingOrders(branchId?: string) {
  const supabase = useSupabase();
  const f = { branch_id: branchId, owing: true };
  return useQuery({
    queryKey: orderKeys.list(f),
    queryFn: async () => {
      const { data, error } = await listQuery(supabase, f).limit(500);
      if (error) return [] as OrderListRow[];
      return data as unknown as OrderListRow[];
    },
  });
}

/** Fetch a single order with full details */
export function useOrder(id: string) {
  const supabase = useSupabase();

  return useQuery({
    queryKey: orderKeys.detail(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        // phone/email come along so "Send receipt" can pre-fill the customer's
        // own number instead of making the cashier ask for it again.
        .select(
          "*, order_items(*, products:product_id(name)), payments(*), profiles!orders_cashier_id_fkey(first_name, last_name), customers(name, phone, email)"
        )
        .eq("id", id)
        .single();

      if (error) throw new Error(friendlyErrorMessage(error));
      return data as OrderWithDetails;
    },
    enabled: !!id,
  });
}
