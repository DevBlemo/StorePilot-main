"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Order } from "@/types/database";

/**
 * A cashier's own sales figures, for the panel on the till.
 *
 * Everything here is scoped to one cashier at one branch. A cashier wants to
 * know how *their* day is going; the branch-wide picture is the back office's
 * job and is already covered by the reports module.
 */

export type SalesPeriod =
  | "today"
  | "yesterday"
  | "last7"
  | "last30"
  | "month"
  | "all";

export const SALES_PERIODS: { value: SalesPeriod; label: string; short: string }[] =
  [
    { value: "today", label: "Today", short: "Today" },
    { value: "yesterday", label: "Yesterday", short: "Yest." },
    { value: "last7", label: "Last 7 days", short: "7d" },
    { value: "last30", label: "Last 30 days", short: "30d" },
    { value: "month", label: "This month", short: "Month" },
    { value: "all", label: "All time", short: "All" },
  ];

export type CashierSalesSummary = {
  total_sales: number;
  order_count: number;
  avg_order: number;
  total_discount: number;
  total_tax: number;
  units_sold: number;
  customers: number;
  refund_total: number;
  refund_count: number;
  first_sale_at: string | null;
  last_sale_at: string | null;
  by_method: { method: string; amount: number; count: number }[];
};

/**
 * Half-open range [from, to) for a period, in the device's local timezone.
 *
 * Local rather than UTC on purpose: a cashier closing up at 9pm in Accra
 * means *their* today. Deriving it from the browser is what makes "Today"
 * agree with the clock on the wall behind the till.
 */
export function periodRange(period: SalesPeriod): {
  from: string | null;
  to: string | null;
} {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const days = (n: number) => {
    const d = new Date(startOfToday);
    d.setDate(d.getDate() - n);
    return d;
  };

  switch (period) {
    case "today":
      return { from: startOfToday.toISOString(), to: null };
    case "yesterday":
      return { from: days(1).toISOString(), to: startOfToday.toISOString() };
    case "last7":
      return { from: days(6).toISOString(), to: null };
    case "last30":
      return { from: days(29).toISOString(), to: null };
    case "month": {
      const d = new Date(startOfToday);
      d.setDate(1);
      return { from: d.toISOString(), to: null };
    }
    case "all":
    default:
      return { from: null, to: null };
  }
}

export const cashierSalesKeys = {
  all: ["cashier_sales"] as const,
  summary: (cashierId: string, branchId: string | null, period: SalesPeriod) =>
    [...cashierSalesKeys.all, "summary", cashierId, branchId ?? "all", period] as const,
  recent: (cashierId: string, branchId: string | null) =>
    [...cashierSalesKeys.all, "recent", cashierId, branchId ?? "all"] as const,
};

/** Aggregate takings for one cashier over one period. */
export function useCashierSales(
  cashierId: string | undefined,
  period: SalesPeriod
) {
  const supabase = useSupabase();
  const branchId = useAuthStore((s) => s.currentBranch?.id ?? null);

  return useQuery({
    enabled: !!cashierId,
    queryKey: cashierSalesKeys.summary(cashierId ?? "", branchId, period),
    queryFn: async () => {
      const { from, to } = periodRange(period);
      const { data, error } = await supabase.rpc("cashier_sales_summary", {
        p_cashier_id: cashierId!,
        p_branch_id: branchId,
        p_from: from,
        p_to: to,
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as CashierSalesSummary;
    },
    // The till rings up sales constantly; anything staler than this and the
    // cashier watches their own sale fail to appear.
    staleTime: 15_000,
  });
}

export type CashierRecentOrder = Pick<
  Order,
  "id" | "total_amount" | "status" | "created_at" | "currency"
> & {
  customers: { name: string } | null;
  order_items: { product_name: string; quantity: number }[];
};

/**
 * The cashier's own last few sales.
 *
 * Today's sales only, newest first — the till shows a cashier their own day
 * and nothing older; history is the back office's job.
 */
export function useCashierRecentOrders(
  cashierId: string | undefined,
  limit = 8
) {
  const supabase = useSupabase();
  const branchId = useAuthStore((s) => s.currentBranch?.id ?? null);

  return useQuery({
    enabled: !!cashierId,
    queryKey: [...cashierSalesKeys.recent(cashierId ?? "", branchId), limit],
    queryFn: async () => {
      let query = supabase
        .from("orders")
        .select(
          "id, total_amount, status, created_at, currency, customers(name), order_items(product_name, quantity)"
        )
        .eq("cashier_id", cashierId!)
        .gte("created_at", periodRange("today").from)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (branchId) query = query.eq("branch_id", branchId);

      const { data, error } = await query;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as unknown as CashierRecentOrder[];
    },
    staleTime: 15_000,
  });
}
