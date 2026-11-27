"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * All report hooks accept an optional explicit `branchId`. When omitted, they
 * read the auth store's `currentBranch` — `null` (All Branches) drops the
 * branch filter entirely so the query aggregates org-wide. The query key
 * includes the resolved branch id so React Query caches each scope separately.
 */

export const reportKeys = {
  all: ["reports"] as const,
  summary: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "summary", from, to, branch] as const,
  salesTrend: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "trend", from, to, branch] as const,
  topProducts: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "top-products", from, to, branch] as const,
  paymentBreakdown: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "payment-breakdown", from, to, branch] as const,
  peakHours: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "peak-hours", from, to, branch] as const,
  productPerformance: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "product-perf", from, to, branch] as const,
  staffPerformance: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "staff-perf", from, to, branch] as const,
  financial: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "financial", from, to, branch] as const,
  branchBreakdown: (from: string, to: string) =>
    [...reportKeys.all, "branch-breakdown", from, to] as const,
  salesByCategory: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "sales-by-category", from, to, branch] as const,
  salesByPayment: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "sales-by-payment", from, to, branch] as const,
  discounts: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "discounts", from, to, branch] as const,
  taxes: (from: string, to: string, branch: string) =>
    [...reportKeys.all, "taxes", from, to, branch] as const,
};

/** Resolve "use the explicit arg, otherwise the active branch, otherwise All". */
export function useResolvedBranch(branchId?: string): string | null {
  const current = useAuthStore((s) => s.currentBranch?.id ?? null);
  return branchId !== undefined ? branchId : current;
}

// ─── Summary Stats ───────────────────────────────────────────────────────────

export type SummaryStats = {
  totalRevenue: number;
  totalOrders: number;
  avgOrderValue: number;
  totalItemsSold: number;
  totalRefunds: number;
  totalDiscount: number;
  totalTax: number;
};

export function useSummaryStats(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.summary(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select("id, total_amount, discount_amount, tax_amount, status")
        .gte("created_at", dateFrom)
        .lte("created_at", `${dateTo}T23:59:59`);
      if (branch) q = q.eq("branch_id", branch);
      const { data: orders, error } = await q;

      if (error) throw new Error(friendlyErrorMessage(error));

      const completed = (orders ?? []).filter((o) => o.status === "completed");
      const refunded = (orders ?? []).filter((o) => o.status === "refunded");

      const { data: items } = await supabase
        .from("order_items")
        .select("quantity, base_quantity, order_id")
        .in(
          "order_id",
          completed.map((o) => o.id ?? "").filter(Boolean)
        );

      const totalRevenue = completed.reduce((s, o) => s + o.total_amount, 0);
      const totalOrders = completed.length;

      return {
        totalRevenue,
        totalOrders,
        avgOrderValue: totalOrders > 0 ? totalRevenue / totalOrders : 0,
        // Base units — one box of four counts as four items sold, matching
        // both the stock it consumed and how the same product sold loose is
        // counted on the next line.
        totalItemsSold: (items ?? []).reduce(
          (s: number, i) => s + Number(i.base_quantity ?? i.quantity ?? 0),
          0
        ),
        totalRefunds: refunded.reduce((s, o) => s + o.total_amount, 0),
        totalDiscount: completed.reduce((s, o) => s + o.discount_amount, 0),
        totalTax: completed.reduce((s, o) => s + o.tax_amount, 0),
      } as SummaryStats;
    },
  });
}

// ─── Sales Trend (daily revenue) ─────────────────────────────────────────────

export type SalesTrendPoint = { date: string; revenue: number; orders: number };

export function useSalesTrend(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.salesTrend(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select("total_amount, created_at")
        .eq("status", "completed")
        .gte("created_at", dateFrom)
        .lte("created_at", `${dateTo}T23:59:59`)
        .order("created_at");
      if (branch) q = q.eq("branch_id", branch);
      const { data, error } = await q;

      if (error) throw new Error(friendlyErrorMessage(error));

      const byDate = new Map<string, { revenue: number; orders: number }>();

      const start = new Date(dateFrom);
      const end = new Date(dateTo);
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const key = d.toISOString().split("T")[0];
        byDate.set(key, { revenue: 0, orders: 0 });
      }

      for (const order of data ?? []) {
        const key = new Date(order.created_at).toISOString().split("T")[0];
        const existing = byDate.get(key) ?? { revenue: 0, orders: 0 };
        byDate.set(key, {
          revenue: existing.revenue + order.total_amount,
          orders: existing.orders + 1,
        });
      }

      return Array.from(byDate.entries()).map(([date, vals]) => ({
        date,
        ...vals,
      })) as SalesTrendPoint[];
    },
  });
}

// ─── Top Products ────────────────────────────────────────────────────────────

export type TopProduct = {
  product_id: string;
  product_name: string;
  totalQty: number;
  totalRevenue: number;
};

export function useTopProducts(
  dateFrom: string,
  dateTo: string,
  limit = 10,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.topProducts(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select("id")
        .eq("status", "completed")
        .gte("created_at", dateFrom)
        .lte("created_at", `${dateTo}T23:59:59`);
      if (branch) q = q.eq("branch_id", branch);
      const { data: orders } = await q;

      if (!orders || orders.length === 0) return [];

      const orderIds = orders.map((o) => o.id);

      const { data: items, error } = await supabase
        .from("order_items")
        .select("product_id, product_name, quantity, base_quantity, total_amount")
        .in("order_id", orderIds);

      if (error) throw new Error(friendlyErrorMessage(error));

      const productMap = new Map<string, TopProduct>();
      for (const item of items ?? []) {
        const key = item.product_id;
        // Base units, so lines sold by the box and by the packet add up to
        // one comparable figure. Identical to `quantity` for every line
        // written before pack sizes existed.
        const baseQty = Number(item.base_quantity ?? item.quantity);
        const existing = productMap.get(key);
        if (existing) {
          existing.totalQty += baseQty;
          existing.totalRevenue += item.total_amount;
        } else {
          productMap.set(key, {
            product_id: item.product_id,
            product_name: item.product_name,
            totalQty: baseQty,
            totalRevenue: item.total_amount,
          });
        }
      }

      return Array.from(productMap.values())
        .sort((a, b) => b.totalRevenue - a.totalRevenue)
        .slice(0, limit);
    },
  });
}

// ─── Payment Method Breakdown ────────────────────────────────────────────────

export type PaymentBreakdown = { method: string; total: number; count: number };

export function usePaymentBreakdown(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.paymentBreakdown(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      // By when the money came in, not when the sale was rung up: a balance
      // paid days later counts on the day it was paid. Still only completed
      // sales; a till sale's payments are written the same moment as the
      // sale, so nothing else moves.
      const build = () => {
        let q = supabase
          .from("payments")
          .select("method, amount, orders!inner(status, branch_id)")
          .eq("status", "completed")
          .gt("amount", 0)
          .eq("orders.status", "completed")
          .gte("created_at", dateFrom)
          .lte("created_at", `${dateTo}T23:59:59`)
          .order("id");
        if (branch) q = q.eq("orders.branch_id", branch);
        return q;
      };
      const payments = await fetchAll<{ method: string; amount: number }>(build).catch(
        (err) => {
          throw new Error(friendlyErrorMessage(err));
        }
      );

      const methodMap = new Map<string, { total: number; count: number }>();
      for (const p of payments ?? []) {
        const existing = methodMap.get(p.method) ?? { total: 0, count: 0 };
        methodMap.set(p.method, {
          total: existing.total + p.amount,
          count: existing.count + 1,
        });
      }

      return Array.from(methodMap.entries()).map(([method, vals]) => ({
        method: method.replace("_", " "),
        ...vals,
      })) as PaymentBreakdown[];
    },
  });
}

// ─── Peak Sales Hours ────────────────────────────────────────────────────────

export type PeakHour = { hour: number; label: string; orders: number; revenue: number };

export function usePeakHours(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.peakHours(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select("total_amount, created_at")
        .eq("status", "completed")
        .gte("created_at", dateFrom)
        .lte("created_at", `${dateTo}T23:59:59`);
      if (branch) q = q.eq("branch_id", branch);
      const { data, error } = await q;

      if (error) throw new Error(friendlyErrorMessage(error));

      const hours = new Array(24).fill(null).map((_, i) => ({
        hour: i,
        label: `${i.toString().padStart(2, "0")}:00`,
        orders: 0,
        revenue: 0,
      }));

      for (const order of data ?? []) {
        const h = new Date(order.created_at).getHours();
        hours[h].orders += 1;
        hours[h].revenue += order.total_amount;
      }

      return hours.filter((h) => h.hour >= 6 && h.hour <= 23);
    },
  });
}

// ─── Staff Performance ───────────────────────────────────────────────────────

export type StaffPerformance = {
  cashier_id: string;
  cashier_name: string;
  totalOrders: number;
  totalRevenue: number;
  avgOrderValue: number;
};

export function useStaffPerformance(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.staffPerformance(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select("cashier_id, total_amount, profiles!orders_cashier_id_fkey(first_name, last_name)")
        .eq("status", "completed")
        .gte("created_at", dateFrom)
        .lte("created_at", `${dateTo}T23:59:59`);
      if (branch) q = q.eq("branch_id", branch);
      const { data, error } = await q;

      if (error) throw new Error(friendlyErrorMessage(error));

      const staffMap = new Map<string, StaffPerformance>();
      for (const order of data ?? []) {
        const key = order.cashier_id;
        const profile = order.profiles as { first_name?: string; last_name?: string } | null;
        const existing = staffMap.get(key);
        if (existing) {
          existing.totalOrders += 1;
          existing.totalRevenue += order.total_amount;
          existing.avgOrderValue = existing.totalRevenue / existing.totalOrders;
        } else {
          staffMap.set(key, {
            cashier_id: key,
            cashier_name: profile
              ? `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim()
              : "Unknown",
            totalOrders: 1,
            totalRevenue: order.total_amount,
            avgOrderValue: order.total_amount,
          });
        }
      }

      return Array.from(staffMap.values()).sort(
        (a, b) => b.totalRevenue - a.totalRevenue
      );
    },
  });
}

// ─── Product Performance (detailed) ──────────────────────────────────────────

export type ProductPerformance = {
  product_id: string;
  product_name: string;
  totalQty: number;
  totalRevenue: number;
  costPrice: number;
  profit: number;
  margin: number;
};

export function useProductPerformance(
  dateFrom: string,
  dateTo: string,
  branchId?: string
) {
  const supabase = useSupabase();
  const branch = useResolvedBranch(branchId);

  return useQuery({
    queryKey: reportKeys.productPerformance(dateFrom, dateTo, branch ?? "all"),
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select("id")
        .eq("status", "completed")
        .gte("created_at", dateFrom)
        .lte("created_at", `${dateTo}T23:59:59`);
      if (branch) q = q.eq("branch_id", branch);
      const { data: orders } = await q;

      if (!orders || orders.length === 0) return [];

      const { data: items, error } = await supabase
        .from("order_items")
        .select(
          "product_id, product_name, quantity, base_quantity, unit_price, total_amount"
        )
        .in("order_id", orders.map((o) => o.id));

      if (error) throw new Error(friendlyErrorMessage(error));

      const productIds = [...new Set((items ?? []).map((i) => i.product_id))];
      const { data: products } = await supabase
        .from("products")
        .select("id, cost_price")
        .in("id", productIds);

      const costMap = new Map(
        (products ?? []).map((p) => [p.id, p.cost_price ?? 0])
      );

      const perfMap = new Map<string, ProductPerformance>();
      for (const item of items ?? []) {
        const cost = costMap.get(item.product_id) ?? 0;
        // products.cost_price is per BASE unit, so COGS has to multiply by
        // base_quantity. Using the sold quantity would cost a box of four at
        // one packet's price and report a ~4x margin on every pack sale.
        // base_quantity is generated and equals quantity for every line
        // predating pack sizes, so historical figures are unchanged.
        const baseQty = Number(item.base_quantity ?? item.quantity);
        // Units sold is likewise counted in base units — otherwise "3" could
        // mean three packets on one line and three boxes on the next, and the
        // total would be meaningless.
        const existing = perfMap.get(item.product_id);
        if (existing) {
          existing.totalQty += baseQty;
          existing.totalRevenue += item.total_amount;
          existing.costPrice += cost * baseQty;
          existing.profit = existing.totalRevenue - existing.costPrice;
          existing.margin =
            existing.totalRevenue > 0
              ? (existing.profit / existing.totalRevenue) * 100
              : 0;
        } else {
          const totalCost = cost * baseQty;
          const profit = item.total_amount - totalCost;
          perfMap.set(item.product_id, {
            product_id: item.product_id,
            product_name: item.product_name,
            totalQty: baseQty,
            totalRevenue: item.total_amount,
            costPrice: totalCost,
            profit,
            margin:
              item.total_amount > 0 ? (profit / item.total_amount) * 100 : 0,
          });
        }
      }

      return Array.from(perfMap.values()).sort(
        (a, b) => b.totalRevenue - a.totalRevenue
      );
    },
  });
}

// ─── Branch Breakdown (for All Branches mode) ────────────────────────────────

export type BranchBreakdownRow = {
  branch_id: string;
  branch_name: string;
  totalRevenue: number;
  totalOrders: number;
  avgOrderValue: number;
};

/**
 * Per-branch revenue breakdown for the date range. Only meaningful when the
 * user is in "All Branches" mode — when a specific branch is scoped, the
 * single-row breakdown duplicates the summary stats, so we skip the query.
 */
export function useBranchBreakdown(dateFrom: string, dateTo: string) {
  const supabase = useSupabase();
  const currentBranch = useAuthStore((s) => s.currentBranch);

  return useQuery({
    queryKey: reportKeys.branchBreakdown(dateFrom, dateTo),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("branch_id, total_amount, branches!branch_id(name)")
        .eq("status", "completed")
        .gte("created_at", dateFrom)
        .lte("created_at", `${dateTo}T23:59:59`);

      if (error) throw new Error(friendlyErrorMessage(error));

      const byBranch = new Map<string, BranchBreakdownRow>();
      for (const row of data ?? []) {
        const branchId = row.branch_id as string;
        // PostgREST returns single-FK embeds as either an object or an
        // array depending on type-generation; handle both shapes.
        const branchEmbed = row.branches as
          | { name: string }
          | { name: string }[]
          | null;
        const branchName = Array.isArray(branchEmbed)
          ? branchEmbed[0]?.name ?? "Unknown branch"
          : branchEmbed?.name ?? "Unknown branch";
        const existing = byBranch.get(branchId);
        if (existing) {
          existing.totalRevenue += row.total_amount;
          existing.totalOrders += 1;
          existing.avgOrderValue =
            existing.totalRevenue / existing.totalOrders;
        } else {
          byBranch.set(branchId, {
            branch_id: branchId,
            branch_name: branchName,
            totalRevenue: row.total_amount,
            totalOrders: 1,
            avgOrderValue: row.total_amount,
          });
        }
      }

      return Array.from(byBranch.values()).sort(
        (a, b) => b.totalRevenue - a.totalRevenue
      ) as BranchBreakdownRow[];
    },
    enabled: currentBranch === null,
  });
}
