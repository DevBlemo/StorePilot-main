"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useResolvedBranch } from "@/hooks/use-reports";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { MovementKind } from "@/lib/stock-movement/kinds";

/**
 * Stock movement reports (migration 00100). Every figure is worked out in
 * the database from the stock records and the activity trail; the browser
 * only lays them out. Dates are calendar days, both included, in the
 * device's time zone.
 */

export class StockMovementNotInstalledError extends Error {
  constructor() {
    super("STOCK_MOVEMENT_NOT_INSTALLED");
  }
}

function rpcError(error: { code?: string; message?: string }): Error {
  const msg = error.message ?? "";
  if (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    (/report_stock|stock_movement|report_staff_stock/.test(msg) && /not find|does not exist/i.test(msg))
  ) {
    return new StockMovementNotInstalledError();
  }
  return new Error(friendlyErrorMessage(error));
}

const retry = (count: number, err: Error) =>
  !(err instanceof StockMovementNotInstalledError) && count < 2;

function timeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

const keys = {
  all: ["stock_movement"] as const,
  of: (name: string, ...parts: unknown[]) => ["stock_movement", name, ...parts] as const,
};

function useBase() {
  const supabase = useSupabase();
  const branch = useResolvedBranch();
  const orgId = useAuthStore((s) => s.organisation?.id);
  return { supabase, branch, enabled: !!orgId };
}

// ─── Per product ─────────────────────────────────────────────────────────────

export type StockSummaryRow = {
  product_id: string;
  product_name: string;
  category_id: string | null;
  category_name: string | null;
  unit: string | null;
  cost_price: number | null;
  is_active: boolean;
  opening: number;
  received: number;
  sold: number;
  returned: number;
  lost: number;
  found: number;
  transfers: number;
  other: number;
  unrecorded: number;
  closing: number;
  stock_now: number;
  sales_value: number;
  movements: number;
};

export function useStockSummary(from: string, to: string) {
  const { supabase, branch, enabled } = useBase();
  return useQuery({
    enabled,
    queryKey: keys.of("summary", branch ?? "all", from, to),
    retry,
    queryFn: async (): Promise<StockSummaryRow[]> => {
      const { data, error } = await supabase.rpc("report_stock_summary", {
        p_branch_id: branch,
        p_from: from,
        p_to: to,
        p_tz: timeZone(),
      });
      if (error) throw rpcError(error);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        product_id: String(r.product_id),
        product_name: String(r.product_name ?? ""),
        category_id: (r.category_id as string | null) ?? null,
        category_name: (r.category_name as string | null) ?? null,
        unit: (r.unit as string | null) ?? null,
        cost_price: r.cost_price === null ? null : num(r.cost_price),
        is_active: r.is_active !== false,
        opening: num(r.opening),
        received: num(r.received),
        sold: num(r.sold),
        returned: num(r.returned),
        lost: num(r.lost),
        found: num(r.found),
        transfers: num(r.transfers),
        other: num(r.other),
        unrecorded: num(r.unrecorded),
        closing: num(r.closing),
        stock_now: num(r.stock_now),
        sales_value: num(r.sales_value),
        movements: num(r.movements),
      }));
    },
  });
}

// ─── Day by day ──────────────────────────────────────────────────────────────

export type StockDayRow = {
  day: string;
  opening: number;
  received: number;
  sold: number;
  returned: number;
  lost: number;
  found: number;
  transfers: number;
  other: number;
  unrecorded: number;
  closing: number;
  sales_count: number;
  sales_value: number;
};

export function useStockDaily(
  from: string,
  to: string,
  filter: { productId?: string | null; categoryId?: string | null } = {}
) {
  const { supabase, branch, enabled } = useBase();
  return useQuery({
    enabled,
    queryKey: keys.of("daily", branch ?? "all", from, to, filter.productId ?? "", filter.categoryId ?? ""),
    retry,
    queryFn: async (): Promise<StockDayRow[]> => {
      const { data, error } = await supabase.rpc("report_stock_daily", {
        p_branch_id: branch,
        p_from: from,
        p_to: to,
        p_tz: timeZone(),
        p_product_id: filter.productId || null,
        p_category_id: filter.categoryId || null,
      });
      if (error) throw rpcError(error);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        day: String(r.day),
        opening: num(r.opening),
        received: num(r.received),
        sold: num(r.sold),
        returned: num(r.returned),
        lost: num(r.lost),
        found: num(r.found),
        transfers: num(r.transfers),
        other: num(r.other),
        unrecorded: num(r.unrecorded),
        closing: num(r.closing),
        sales_count: num(r.sales_count),
        sales_value: num(r.sales_value),
      }));
    },
  });
}

// ─── Every movement ──────────────────────────────────────────────────────────

export type StockMovementLine = {
  id: string;
  source: "record" | "unrecorded";
  occurred_at: string;
  recorded_at: string;
  product_id: string;
  product_name: string;
  category_name: string | null;
  unit: string | null;
  kind: MovementKind;
  quantity: number;
  balance_after: number;
  user_id: string | null;
  user_name: string | null;
  user_role: string | null;
  notes: string | null;
  order_id: string | null;
  qty_before: number | null;
  qty_after: number | null;
};

/** The database returns at most this many lines per request. */
export const MOVEMENT_LIMIT = 2000;

export function useStockMovementLines(
  from: string,
  to: string,
  filter: {
    productId?: string | null;
    categoryId?: string | null;
    userId?: string | null;
    kinds?: MovementKind[] | null;
  } = {}
) {
  const { supabase, branch, enabled } = useBase();
  return useQuery({
    enabled,
    queryKey: keys.of(
      "lines",
      branch ?? "all",
      from,
      to,
      filter.productId ?? "",
      filter.categoryId ?? "",
      filter.userId ?? "",
      (filter.kinds ?? []).join(",")
    ),
    retry,
    queryFn: async (): Promise<StockMovementLine[]> => {
      const { data, error } = await supabase.rpc("report_stock_movements", {
        p_branch_id: branch,
        p_from: from,
        p_to: to,
        p_tz: timeZone(),
        p_product_id: filter.productId || null,
        p_category_id: filter.categoryId || null,
        p_user_id: filter.userId || null,
        p_kinds: filter.kinds?.length ? filter.kinds : null,
        p_limit: MOVEMENT_LIMIT,
      });
      if (error) throw rpcError(error);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        source: r.source === "unrecorded" ? "unrecorded" : "record",
        occurred_at: String(r.occurred_at),
        recorded_at: String(r.recorded_at ?? r.occurred_at),
        product_id: String(r.product_id),
        product_name: String(r.product_name ?? ""),
        category_name: (r.category_name as string | null) ?? null,
        unit: (r.unit as string | null) ?? null,
        kind: String(r.kind) as MovementKind,
        quantity: num(r.quantity),
        balance_after: num(r.balance_after),
        user_id: (r.user_id as string | null) ?? null,
        user_name: (r.user_name as string | null) ?? null,
        user_role: (r.user_role as string | null) ?? null,
        notes: (r.notes as string | null) ?? null,
        order_id: (r.order_id as string | null) ?? null,
        qty_before: r.qty_before === null || r.qty_before === undefined ? null : num(r.qty_before),
        qty_after: r.qty_after === null || r.qty_after === undefined ? null : num(r.qty_after),
      }));
    },
  });
}

// ─── Per person ──────────────────────────────────────────────────────────────

export type StaffStockRow = {
  user_id: string | null;
  user_name: string | null;
  user_role: string | null;
  sales_count: number;
  units_sold: number;
  sales_value: number;
  discounts_given: number;
  cancelled_count: number;
  cancelled_value: number;
  refund_count: number;
  refund_value: number;
  edited_count: number;
  edited_reduction: number;
  deleted_sales: number;
  loss_units: number;
  loss_value: number;
  removed_units: number;
  added_units: number;
  unrecorded_count: number;
  late_entries: number;
};

export function useStaffStockActivity(from: string, to: string) {
  const { supabase, branch, enabled } = useBase();
  return useQuery({
    enabled,
    queryKey: keys.of("staff", branch ?? "all", from, to),
    retry,
    queryFn: async (): Promise<StaffStockRow[]> => {
      const { data, error } = await supabase.rpc("report_staff_stock_activity", {
        p_branch_id: branch,
        p_from: from,
        p_to: to,
        p_tz: timeZone(),
      });
      if (error) throw rpcError(error);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => {
        const row = { ...r } as Record<string, unknown>;
        for (const k of Object.keys(row)) {
          if (!["user_id", "user_name", "user_role"].includes(k)) row[k] = num(row[k]);
        }
        return {
          ...(row as unknown as StaffStockRow),
          user_id: (r.user_id as string | null) ?? null,
          user_name: (r.user_name as string | null) ?? null,
          user_role: (r.user_role as string | null) ?? null,
        };
      });
    },
  });
}

// ─── Needs attention ─────────────────────────────────────────────────────────

export type StockFlagKind =
  | "unrecorded"
  | "records_deleted"
  | "sales_deleted"
  | "sale_edited"
  | "loss"
  | "removed"
  | "sale_cancelled"
  | "refund"
  | "till_shortfall"
  | "late_entry";

export type StockFlag = {
  flag: StockFlagKind;
  severity: "high" | "medium" | "low";
  occurred_at: string;
  recorded_at: string;
  user_id: string | null;
  user_name: string | null;
  product_id: string | null;
  product_name: string | null;
  quantity: number | null;
  value: number | null;
  order_id: string | null;
  detail: string;
};

export function useStockFlags(from: string, to: string) {
  const { supabase, branch, enabled } = useBase();
  return useQuery({
    enabled,
    queryKey: keys.of("flags", branch ?? "all", from, to),
    retry,
    queryFn: async (): Promise<StockFlag[]> => {
      const { data, error } = await supabase.rpc("report_stock_flags", {
        p_branch_id: branch,
        p_from: from,
        p_to: to,
        p_tz: timeZone(),
      });
      if (error) throw rpcError(error);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        flag: String(r.flag) as StockFlagKind,
        severity: (r.severity as StockFlag["severity"]) ?? "low",
        occurred_at: String(r.occurred_at),
        recorded_at: String(r.recorded_at ?? r.occurred_at),
        user_id: (r.user_id as string | null) ?? null,
        user_name: (r.user_name as string | null) ?? null,
        product_id: (r.product_id as string | null) ?? null,
        product_name: (r.product_name as string | null) ?? null,
        quantity: r.quantity === null || r.quantity === undefined ? null : num(r.quantity),
        value: r.value === null || r.value === undefined ? null : num(r.value),
        order_id: (r.order_id as string | null) ?? null,
        detail: String(r.detail ?? ""),
      }));
    },
  });
}
