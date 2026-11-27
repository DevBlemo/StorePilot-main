"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useResolvedBranch } from "@/hooks/use-reports";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * Financial reporting — thin wrappers over the database aggregates in
 * migration 00092 (report_financial_summary / _trend / report_product_
 * profitability). Every figure is computed in Postgres from recorded data;
 * nothing here estimates or fills gaps. See the migration for definitions.
 */

/** Thrown when the reporting functions aren't installed yet (00092 not run). */
export class ReportsNotInstalledError extends Error {
  constructor() {
    super("REPORTS_NOT_INSTALLED");
  }
}

function rpcError(error: { code?: string; message?: string }): Error {
  if (error.code === "PGRST202" || error.code === "42883" || /report_(financial|product)/.test(error.message ?? "") && /not find|does not exist/i.test(error.message ?? "")) {
    return new ReportsNotInstalledError();
  }
  return new Error(friendlyErrorMessage(error));
}

/** Inclusive calendar dates → half-open instants at local midnight. */
export function periodBounds(from: string, to: string): { from: string; to: string } {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  end.setDate(end.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

/** The period of equal length immediately before [from, to]. */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const prevEnd = new Date(start);
  prevEnd.setDate(prevEnd.getDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setDate(prevStart.getDate() - (days - 1));
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { from: iso(prevStart), to: iso(prevEnd) };
}

export type FinancialSummary = {
  orders: number;
  units: number;
  gross_sales: number;
  line_discounts: number;
  order_discounts: number;
  refunds: number;
  refund_count: number;
  tax_collected: number;
  cogs_sold: number;
  returns_cost: number;
  revenue_cost_recorded: number;
  revenue_cost_estimated: number;
  revenue_cost_missing: number;
  products_missing_cost_sold: number;
  loss_damage: number;
  loss_theft: number;
  loss_shrinkage: number;
  stock_found: number;
  losses_missing_cost: number;
  expenses: number;
  expenses_org_wide_excluded: number;
  expenses_pending_count: number;
  expenses_pending_amount: number;
  expenses_by_category: { category: string; amount: number }[];
  active_products: number;
  active_products_missing_cost: number;
};

/** The statement, derived once so every screen agrees on the arithmetic. */
export type ProfitAndLoss = {
  grossSales: number;
  discounts: number;
  refunds: number;
  netSales: number;
  /** Net sales of lines whose cost is known (recorded or estimated). */
  costedSales: number;
  cogs: number;
  /** Share of net sales (0–1) whose cost is known. */
  costCoverage: number;
  /** Gross profit on the costed share only — the only gross profit we can state. */
  grossProfit: number;
  /**
   * False only when there were sales and none had a cost. No sales at all
   * is a known gross profit of zero, not an unknown one.
   */
  grossProfitKnown: boolean;
  grossMargin: number | null;
  inventoryLosses: number;
  expenses: number;
  /** Null unless every sale is costed: otherwise net profit can't be known. */
  netProfit: number | null;
  netMargin: number | null;
  /** Net profit computed on costed sales, for a partial view. */
  netProfitOnCosted: number;
  estimatedCostShare: number;
};

export function toProfitAndLoss(s: FinancialSummary): ProfitAndLoss {
  const discounts = n(s.line_discounts) + n(s.order_discounts);
  const netSalesBeforeRefunds = n(s.gross_sales) - discounts;
  const netSales = netSalesBeforeRefunds - n(s.refunds);
  const costedBeforeRefunds = n(s.revenue_cost_recorded) + n(s.revenue_cost_estimated);
  const costCoverage =
    netSalesBeforeRefunds > 0 ? costedBeforeRefunds / netSalesBeforeRefunds : 1;
  // Refunds are not itemised by cost source; apportion them by coverage so
  // the costed slice stays internally consistent.
  const costedSales = costedBeforeRefunds - n(s.refunds) * costCoverage;
  const cogs = n(s.cogs_sold) - n(s.returns_cost);
  const grossProfit = costedSales - cogs;
  // Losses only. Stock "found" in a count is NOT netted off: a stock-take
  // is often how opening quantities get entered, and counting those as a
  // gain would turn a shop's first count into a huge fake profit. It's
  // shown on the statement as information instead.
  const inventoryLosses =
    n(s.loss_damage) + n(s.loss_theft) + n(s.loss_shrinkage);
  const expenses = n(s.expenses);
  const complete = n(s.revenue_cost_missing) <= 0.005;
  const netProfitOnCosted = grossProfit - inventoryLosses - expenses;
  return {
    grossSales: n(s.gross_sales),
    discounts,
    refunds: n(s.refunds),
    netSales,
    costedSales,
    cogs,
    costCoverage,
    grossProfit,
    grossProfitKnown: costedSales > 0 || netSalesBeforeRefunds <= 0.005,
    grossMargin: costedSales > 0 ? grossProfit / costedSales : null,
    inventoryLosses,
    expenses,
    netProfit: complete ? netProfitOnCosted : null,
    netMargin: complete && netSales > 0 ? netProfitOnCosted / netSales : null,
    netProfitOnCosted,
    estimatedCostShare:
      costedBeforeRefunds > 0 ? n(s.revenue_cost_estimated) / costedBeforeRefunds : 0,
  };
}

const n = (v: unknown) => Number(v ?? 0) || 0;

export function useFinancialSummary(from: string, to: string, branchId?: string) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);
  return useQuery({
    queryKey: ["financials", "summary", from, to, branch ?? "all"],
    queryFn: async () => {
      const b = periodBounds(from, to);
      const { data, error } = await supabase.rpc("report_financial_summary", {
        p_branch_id: branch,
        p_from: b.from,
        p_to: b.to,
      });
      if (error) throw rpcError(error);
      return data as FinancialSummary;
    },
    retry: (count, err) => !(err instanceof ReportsNotInstalledError) && count < 2,
  });
}

export type TrendPoint = {
  bucket: string;
  net_sales: number;
  cogs: number;
  /** Net sales of costed lines only. */
  costed_sales: number;
  /** Gross profit on costed sales only. */
  gross_profit: number;
  expenses: number;
  /** Null when any sale in the bucket has no cost. */
  net_profit: number | null;
  revenue_missing_cost: number;
};

export function useFinancialTrend(
  from: string,
  to: string,
  bucket: "day" | "week" | "month",
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);
  return useQuery({
    queryKey: ["financials", "trend", from, to, bucket, branch ?? "all"],
    queryFn: async () => {
      const b = periodBounds(from, to);
      const { data, error } = await supabase.rpc("report_financial_trend", {
        p_branch_id: branch,
        p_from: b.from,
        p_to: b.to,
        p_bucket: bucket,
      });
      if (error) throw rpcError(error);
      return (data ?? []) as TrendPoint[];
    },
    retry: (count, err) => !(err instanceof ReportsNotInstalledError) && count < 2,
  });
}

export type ProductProfitRow = {
  product_id: string;
  name: string;
  category: string | null;
  unit: string | null;
  price: number | null;
  cost: number | null;
  track_inventory: boolean;
  created_at: string;
  units_sold: number;
  orders: number;
  gross_sales: number;
  discounts: number;
  net_sales: number;
  /** Null when any sold line had no cost — profit can't be stated. */
  cogs: number | null;
  cost_status: "recorded" | "estimated" | "missing";
  returned_units: number;
  stock: number;
  stock_value_cost: number | null;
  stock_value_retail: number;
  last_sold_at: string | null;
};

export function useProductProfitability(from: string, to: string, branchId?: string) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);
  return useQuery({
    queryKey: ["financials", "products", from, to, branch ?? "all"],
    queryFn: async () => {
      const b = periodBounds(from, to);
      const { data, error } = await supabase.rpc("report_product_profitability", {
        p_branch_id: branch,
        p_from: b.from,
        p_to: b.to,
      });
      if (error) throw rpcError(error);
      return ((data ?? []) as ProductProfitRow[]).map((r) => ({
        ...r,
        units_sold: n(r.units_sold),
        net_sales: n(r.net_sales),
        gross_sales: n(r.gross_sales),
        discounts: n(r.discounts),
        cogs: r.cogs === null ? null : n(r.cogs),
        stock: n(r.stock),
        returned_units: n(r.returned_units),
        price: r.price === null ? null : n(r.price),
        cost: r.cost === null ? null : n(r.cost),
        stock_value_cost: r.stock_value_cost === null ? null : n(r.stock_value_cost),
        stock_value_retail: n(r.stock_value_retail),
      }));
    },
    retry: (count, err) => !(err instanceof ReportsNotInstalledError) && count < 2,
  });
}
