"use client";

import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { createSearcher } from "@/lib/utils/ranked-search";
import type {
  Invoice,
  InvoiceItem,
  InvoicePayment,
  InvoiceStatus,
} from "@/types/database";

export const invoiceKeys = {
  all: ["invoices"] as const,
  list: (filters: InvoiceFilters) =>
    [...invoiceKeys.all, "list", filters] as const,
  detail: (id: string) => [...invoiceKeys.all, "detail", id] as const,
  stats: () => [...invoiceKeys.all, "stats"] as const,
};

export type InvoiceFilters = {
  status?: InvoiceStatus | "all";
  customer_id?: string;
  branch_id?: string;
  date_from?: string;
  date_to?: string;
  search?: string;
};

export type InvoiceListRow = Invoice & {
  customers: { name: string } | null;
};

export type InvoiceDetail = Invoice & {
  customers:
    | {
        id: string;
        name: string;
        email: string | null;
        phone: string | null;
        address: string | null;
      }
    | null;
  items: InvoiceItem[];
  payments: InvoicePayment[];
  branches: { name: string } | null;
  created_by_profile: { first_name: string; last_name: string } | null;
};

/** Invoice number first (exact hit on top), then customer. */
const invoiceSearcher = createSearcher<InvoiceListRow>((r) => [
  { value: r.invoice_number, weight: 3, code: true },
  { value: r.customer_name, weight: 2 },
  { value: r.customers?.name, weight: 2 },
  { value: Number((r as { total_amount?: number }).total_amount ?? 0).toFixed(2), weight: 1 },
  { value: r.status, weight: 0.5 },
]);

/**
 * Invoice list with filters.
 *
 * The newest 200 are loaded once per filter set — search is not in the key,
 * so typing never refetches — and searched in the browser from the first
 * character. Once typing pauses, a server lookup by invoice number and
 * customer adds matches older than those 200, which search used to miss.
 */
export function useInvoices(filters: InvoiceFilters = {}) {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);
  const { search: rawSearch, ...rest } = filters;
  const search = rawSearch?.trim() ?? "";
  const debounced = useDebouncedValue(search, 250);

  const listQuery = () => {
    let q = supabase
      .from("invoices")
      .select("*, customers(name)")
      .order("created_at", { ascending: false });
    if (rest.status && rest.status !== "all") q = q.eq("status", rest.status);
    if (rest.customer_id) q = q.eq("customer_id", rest.customer_id);
    if (rest.branch_id) q = q.eq("branch_id", rest.branch_id);
    if (rest.date_from) q = q.gte("issue_date", rest.date_from);
    if (rest.date_to) q = q.lte("issue_date", rest.date_to);
    return q;
  };

  const base = useQuery({
    enabled: !!orgId,
    queryKey: invoiceKeys.list(rest),
    queryFn: async () => {
      const { data, error } = await listQuery().limit(200);
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as InvoiceListRow[];
    },
  });

  const older = useQuery({
    enabled: !!orgId && debounced.length >= 2,
    queryKey: [...invoiceKeys.list(rest), "search", debounced] as const,
    queryFn: async () => {
      const safe = debounced.replace(/[,()%\\*]/g, "");
      if (!safe) return [] as InvoiceListRow[];
      const { data, error } = await listQuery()
        .or(`invoice_number.ilike.%${safe}%,customer_name.ilike.%${safe}%`)
        .limit(200);
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as InvoiceListRow[];
    },
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const data = useMemo(() => {
    if (!base.data || !search) return base.data;
    const merged = new Map<string, InvoiceListRow>();
    for (const r of base.data) merged.set(r.id, r);
    if (debounced.length >= 2) {
      for (const r of older.data ?? []) if (!merged.has(r.id)) merged.set(r.id, r);
    }
    const all = Array.from(merged.values()).sort((a, b) =>
      a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0
    );
    return invoiceSearcher.search(all, search, { keepOrder: true });
  }, [base.data, older.data, search, debounced]);

  return { data, isLoading: base.isLoading, error: base.error };
}

export function useInvoice(id: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!id,
    queryKey: invoiceKeys.detail(id ?? ""),
    queryFn: async () => {
      const [parent, items, payments] = await Promise.all([
        supabase
          .from("invoices")
          .select(
            "*, customers(id, name, email, phone, address), branches(name), created_by_profile:profiles!invoices_created_by_fkey(first_name, last_name)"
          )
          .eq("id", id!)
          .single(),
        supabase
          .from("invoice_items")
          .select("*")
          .eq("invoice_id", id!)
          .order("position"),
        supabase
          .from("invoice_payments")
          .select("*, profiles:recorded_by(first_name, last_name)")
          .eq("invoice_id", id!)
          .order("paid_at", { ascending: false }),
      ]);

      if (parent.error) throw new Error(friendlyErrorMessage(parent.error));
      if (items.error) throw new Error(friendlyErrorMessage(items.error));
      if (payments.error) throw new Error(friendlyErrorMessage(payments.error));

      return {
        ...(parent.data as Invoice),
        items: items.data as InvoiceItem[],
        payments: payments.data as InvoicePayment[],
      } as unknown as InvoiceDetail;
    },
  });
}

export type InvoiceStats = {
  outstanding: number;
  overdue: number;
  paid_this_month: number;
  open_count: number;
  overdue_count: number;
};

/** Lightweight aggregates for the list page header cards. */
export function useInvoiceStats() {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: invoiceKeys.stats(),
    queryFn: async (): Promise<InvoiceStats> => {
      // Pull a slim shape — only fields we aggregate.
      const { data, error } = await supabase
        .from("invoices")
        .select("status, total_amount, paid_amount, balance_amount, issue_date")
        .neq("status", "draft")
        .neq("status", "cancelled")
        .limit(2000);
      if (error) throw new Error(friendlyErrorMessage(error));

      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
        .toISOString()
        .slice(0, 10);

      let outstanding = 0;
      let overdue = 0;
      let paidThisMonth = 0;
      let openCount = 0;
      let overdueCount = 0;

      for (const row of (data as Array<{
        status: InvoiceStatus;
        total_amount: number;
        paid_amount: number;
        balance_amount: number;
        issue_date: string;
      }>) ?? []) {
        if (row.status === "paid" && row.issue_date >= monthStart) {
          paidThisMonth += row.total_amount;
        }
        if (row.balance_amount > 0) {
          outstanding += row.balance_amount;
          openCount += 1;
        }
        if (row.status === "overdue") {
          overdue += row.balance_amount;
          overdueCount += 1;
        }
      }
      return {
        outstanding,
        overdue,
        paid_this_month: paidThisMonth,
        open_count: openCount,
        overdue_count: overdueCount,
      };
    },
  });
}
