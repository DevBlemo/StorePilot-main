"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createSearcher } from "@/lib/utils/ranked-search";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Customer, Order, PaymentMethod } from "@/types/database";
import { recordCustomerPayment } from "@/lib/orders/balance-actions";

export const customerKeys = {
  all: ["customers"] as const,
  list: (search?: string, branch?: string) =>
    [...customerKeys.all, "list", search ?? "", branch ?? "all"] as const,
  detail: (id: string) => [...customerKeys.all, "detail", id] as const,
  orders: (id: string) => [...customerKeys.all, "orders", id] as const,
};

export type CustomerInsert = {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  business_name?: string;
  tax_id?: string;
  credit_limit?: number;
  notes?: string;
  tags?: string[];
  /** How they found the shop — see constants/customer-sources.ts. */
  acquisition_source?: string | null;
};

/**
 * True when the database doesn't have customers.acquisition_source yet
 * (migration 00090 not run). Saving then retries without the field, so
 * adding a customer never fails just because the source can't be stored.
 */
function missingSourceColumn(error: { code?: string; message?: string }): boolean {
  return (
    error.code === "PGRST204" ||
    error.code === "42703" ||
    /acquisition_source/.test(error.message ?? "")
  );
}

export type CustomerUpdate = Partial<CustomerInsert>;

/** Customer with computed segment */
export type CustomerWithSegment = Customer & {
  segment: "new" | "regular" | "vip" | "whale" | "at_risk";
};

function computeSegment(customer: Customer): CustomerWithSegment["segment"] {
  const daysSinceLastPurchase = customer.last_purchase_at
    ? Math.floor(
        (Date.now() - new Date(customer.last_purchase_at).getTime()) /
          (1000 * 60 * 60 * 24)
      )
    : Infinity;

  const daysSinceCreation = Math.floor(
    (Date.now() - new Date(customer.created_at).getTime()) /
      (1000 * 60 * 60 * 24)
  );

  // VIP: has spent a lot (top tier) — using loyalty points as proxy
  if (customer.loyalty_points >= 5000) return "whale";
if (customer.loyalty_points >= 500) return "vip";

  // At-risk: hasn't purchased in 60+ days but has purchased before
  if (customer.last_purchase_at && daysSinceLastPurchase >= 60) return "at_risk";
  // New: created within last 30 days
  if (daysSinceCreation <= 30) return "new";
  // Regular: everyone else
  return "regular";
}

/**
 * Fetch customers with optional search and branch scoping.
 *
 * Customers are an org-level entity (no branch_id column), but in
 * single-branch mode we want to see only customers who have actually
 * shopped at that branch. Implemented as a two-step query: first pull
 * the distinct customer_ids from orders at the active branch, then
 * filter the customer rows by that set. RLS already scopes both tables
 * to the tenant, so cross-org data can't leak.
 *
 * Branch scope resolves from the auth store unless `branchId` is passed
 * explicitly. `null` → All Branches → no filter.
 */
/** Ranked: name first, then phone (any format), email, address. */
const customerSearcher = createSearcher<CustomerWithSegment>((c) => [
  { value: c.name, weight: 3 },
  { value: c.phone, phone: true, weight: 2 },
  { value: c.email, weight: 1.5 },
  { value: (c as { address?: string | null }).address, weight: 0.5 },
]);

const customerSelectors = new Map<string, (rows: CustomerWithSegment[]) => CustomerWithSegment[]>();
function selectCustomers(search: string) {
  let fn = customerSelectors.get(search);
  if (!fn) {
    fn = (rows) => customerSearcher.search(rows, search);
    if (customerSelectors.size > 200) customerSelectors.clear();
    customerSelectors.set(search, fn);
  }
  return fn;
}

export function useCustomers(search?: string, branchId?: string) {
  const supabase = useSupabase();
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const target = branchId !== undefined ? branchId : currentBranch?.id ?? null;

  // The search string is NOT part of the key or the request: the list is
  // fetched once per branch scope and searched in the browser, ranked, from
  // the first character. It used to send an ILIKE query per keystroke (no
  // delay at the till), wait on the network, and return alphabetical order.
  return useQuery({
    queryKey: customerKeys.list(undefined, target ?? "all"),
    queryFn: async () => {
      // Every page of both lists: one request stops at the API's 1,000-row
      // cap, which would hide customers from search without any error.
      const [customers, orderRows] = await Promise.all([
        fetchAll<Customer>(() =>
          supabase.from("customers").select("*").order("name").order("id")
        ),
        target
          ? fetchAll<{ customer_id: string | null }>(() =>
              supabase
                .from("orders")
                .select("customer_id")
                .eq("branch_id", target)
                .not("customer_id", "is", null)
                .order("id")
            )
          : Promise.resolve(null),
      ]).catch((error) => {
        throw new Error(friendlyErrorMessage(error));
      });

      // Branch scope filtered here rather than with .in(ids) in the URL,
      // which grows by 37 characters per customer and fails long before the
      // customer list gets large.
      let rows = customers;
      if (orderRows) {
        const allowed = new Set(
          orderRows.map((o) => o.customer_id).filter((id): id is string => !!id)
        );
        rows = customers.filter((c) => allowed.has(c.id));
      }

      return rows.map((c) => ({
        ...c,
        segment: computeSegment(c),
      })) as CustomerWithSegment[];
    },
    select: selectCustomers(search?.trim() ?? ""),
  });
}

/** Fetch a single customer */
export function useCustomer(id: string) {
  const supabase = useSupabase();

  return useQuery({
    queryKey: customerKeys.detail(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("customers")
        .select("*")
        .eq("id", id)
        .single();
      if (error) throw new Error(friendlyErrorMessage(error));
      const customer = data as Customer;
      return { ...customer, segment: computeSegment(customer) } as CustomerWithSegment;
    },
    enabled: !!id,
  });
}

/** Fetch orders for a specific customer */
export function useCustomerOrders(customerId: string) {
  const supabase = useSupabase();

  return useQuery({
    queryKey: customerKeys.orders(customerId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("*")
        .eq("customer_id", customerId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as Order[];
    },
    enabled: !!customerId,
  });
}

/** Create a new customer */
export function useCreateCustomer() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useMutation({
    mutationFn: async (input: CustomerInsert) => {
      if (!orgId) {
        throw new Error("Your session is still loading — try again in a moment.");
      }
      const row = {
        org_id: orgId,
        name: input.name,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        business_name: input.business_name ?? null,
        tax_id: input.tax_id ?? null,
        credit_limit: input.credit_limit ?? 0,
        notes: input.notes ?? null,
        tags: input.tags ?? [],
        acquisition_source: input.acquisition_source?.trim() || null,
      };
      let { data, error } = await supabase.from("customers").insert(row).select().single();
      if (error && missingSourceColumn(error)) {
        const { acquisition_source: _omit, ...withoutSource } = row;
        void _omit;
        ({ data, error } = await supabase
          .from("customers")
          .insert(withoutSource)
          .select()
          .single());
      }
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as Customer;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

/** Update a customer */
export function useUpdateCustomer() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...updates }: CustomerUpdate & { id: string }) => {
      let { data, error } = await supabase
        .from("customers")
        .update(updates)
        .eq("id", id)
        .select()
        .single();
      // Before migration 00090, save everything else rather than nothing.
      if (error && missingSourceColumn(error) && "acquisition_source" in updates) {
        const { acquisition_source: _omit, ...rest } = updates;
        void _omit;
        ({ data, error } = await supabase
          .from("customers")
          .update(rest)
          .eq("id", id)
          .select()
          .single());
      }
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as Customer;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: customerKeys.all });
      queryClient.invalidateQueries({ queryKey: customerKeys.detail(data.id) });
    },
  });
}

/** Record a payment against a customer's outstanding balance */
export function useRecordCustomerPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      amount,
      method = "cash",
    }: {
      id: string;
      amount: number;
      method?: PaymentMethod;
    }) => {
      // Server side: pays off the customer's part-paid sales first, so the
      // money shows on those sales, the shift and the payment reports.
      const res = await recordCustomerPayment({ customer_id: id, amount, method });
      if (!res.ok) throw new Error(res.error);
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: customerKeys.all });
      queryClient.invalidateQueries({ queryKey: customerKeys.detail(vars.id) });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}

// ─── Merge & Duplicates ─────────────────────────────────────────────────────

export type MergeCustomersResult = {
  ok: boolean;
  orders_moved: number;
  merged_loyalty_points: number;
  merged_outstanding: number;
  merged_loser_name: string;
};

/**
 * Merge two customers via the merge_customers RPC. The `loser` is deleted;
 * their orders, loyalty points, and outstanding balance roll up onto the
 * `winner`. Both records must be in the caller's org and the caller must
 * be an org admin.
 */
export function useMergeCustomers() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      winnerId,
      loserId,
    }: {
      winnerId: string;
      loserId: string;
    }) => {
      const { data, error } = await supabase.rpc("merge_customers", {
        p_winner_id: winnerId,
        p_loser_id: loserId,
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as MergeCustomersResult;
    },
    onSuccess: () => {
      // Both lists and any cached order queries can be affected by the
      // customer_id reassignment, so blow away both keys.
      queryClient.invalidateQueries({ queryKey: customerKeys.all });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}

/**
 * Find likely duplicates of a given customer in the same org by exact phone
 * or email match. Cheap heuristic that catches the common case (same person
 * registered twice from different tills with the same phone).
 */
export function usePossibleDuplicates(customerId: string) {
  const supabase = useSupabase();

  return useQuery({
    queryKey: [...customerKeys.detail(customerId), "duplicates"] as const,
    queryFn: async () => {
      const { data: current, error: curErr } = await supabase
        .from("customers")
        .select("id, phone, email")
        .eq("id", customerId)
        .maybeSingle();
      if (curErr) throw new Error(friendlyErrorMessage(curErr));
      if (!current) return [] as Customer[];

      const phone = current.phone?.trim();
      const email = current.email?.trim().toLowerCase();
      const filters: string[] = [];
      if (phone) filters.push(`phone.eq.${phone}`);
      if (email) filters.push(`email.eq.${email}`);

      // Nothing to compare on → no duplicates by exact match.
      if (filters.length === 0) return [] as Customer[];

      const { data, error } = await supabase
        .from("customers")
        .select("*")
        .or(filters.join(","))
        .neq("id", customerId)
        .order("name");
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as Customer[];
    },
    enabled: !!customerId,
  });
}
