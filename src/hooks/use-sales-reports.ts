"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { reportKeys, useResolvedBranch } from "@/hooks/use-reports";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * RPC-backed sales report hooks (migration 00068). Unlike the older report
 * hooks, aggregation happens in SQL — the browser receives finished numbers.
 * All RPCs accept a NULL branch (= All Branches) and use half-open ranges,
 * so the picker's inclusive `to` date is converted to an exclusive bound.
 */

/** Inclusive YYYY-MM-DD → exclusive next-day bound for the RPCs' `< p_to`. */
function exclusiveEnd(to: string): string {
  const d = new Date(`${to}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().split("T")[0];
}

// ─── Sales by category ───────────────────────────────────────────────────────

export type CategorySalesRow = {
  category_id: string;
  category_name: string;
  units: number;
  revenue: number;
  cost: number;
  profit: number;
  margin_pct: number;
  order_count: number;
};

export function useSalesByCategory(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.salesByCategory(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("report_sales_by_category", {
        p_branch_id: branch,
        p_from: dateFrom,
        p_to: exclusiveEnd(dateTo),
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as CategorySalesRow[];
    },
  });
}

// ─── Sales by payment type ───────────────────────────────────────────────────

export type PaymentMethodRow = {
  method: string;
  gross: number;
  refunded: number;
  net: number;
  transaction_count: number;
  refund_count: number;
};

export type PaymentTypeReport = {
  methods: PaymentMethodRow[];
  totals: {
    gross: number;
    refunded: number;
    net: number;
    transaction_count: number;
    refund_count: number;
  };
  /** Still owed on part-paid sales, right now (migration 00094). */
  owing?: { total: number; order_count: number };
};

export function useSalesByPayment(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.salesByPayment(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("report_sales_by_payment", {
        p_branch_id: branch,
        p_from: dateFrom,
        p_to: exclusiveEnd(dateTo),
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as PaymentTypeReport;
    },
  });
}

// ─── Discounts ───────────────────────────────────────────────────────────────

export type DiscountsReport = {
  totals: {
    discount_total: number;
    discounted_order_count: number;
    order_count: number;
    gross_sales: number;
    discount_pct_of_gross: number;
    avg_discount: number;
  };
  by_day: { day: string; discount_total: number; discounted_orders: number }[];
  by_cashier: {
    cashier_id: string;
    cashier_name: string;
    discount_total: number;
    discounted_orders: number;
    total_orders: number;
  }[];
  top_orders: {
    id: string;
    created_at: string;
    total_amount: number;
    discount_amount: number;
    cashier_name: string;
  }[];
};

export function useDiscountsReport(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.discounts(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("report_discounts", {
        p_branch_id: branch,
        p_from: dateFrom,
        p_to: exclusiveEnd(dateTo),
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as DiscountsReport;
    },
  });
}

// ─── Taxes ───────────────────────────────────────────────────────────────────

export type TaxesReport = {
  totals: {
    tax_collected: number;
    taxable_revenue: number;
    non_taxable_revenue: number;
    taxed_order_count: number;
    order_count: number;
    refunded_order_tax: number;
  };
  by_day: { day: string; tax_collected: number }[];
  by_rate: {
    tax_rate: number;
    tax_collected: number;
    net_sales: number;
    units: number;
  }[];
};

export function useTaxesReport(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.taxes(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("report_taxes", {
        p_branch_id: branch,
        p_from: dateFrom,
        p_to: exclusiveEnd(dateTo),
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as TaxesReport;
    },
  });
}
