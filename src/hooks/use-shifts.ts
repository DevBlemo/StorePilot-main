"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Shift } from "@/types/database";

export const shiftKeys = {
  all: ["shifts"] as const,
  byCashier: (cashierId: string) => [...shiftKeys.all, "cashier", cashierId] as const,
};

export type ShiftWithStats = Shift & {
  order_count: number;
  total_revenue: number;
};

/**
 * Recent shifts for one cashier, with each shift's order count + revenue
 * computed from orders falling between opened_at and closed_at (or now()
 * for the still-open shift).
 *
 * Stays small — last 20 shifts. RLS scopes to org automatically.
 */
export function useCashierShifts(cashierId: string | undefined) {
  const supabase = useSupabase();

  return useQuery({
    enabled: !!cashierId,
    queryKey: shiftKeys.byCashier(cashierId ?? ""),
    queryFn: async (): Promise<ShiftWithStats[]> => {
      const { data: shifts, error } = await supabase
        .from("shifts")
        .select("*")
        .eq("cashier_id", cashierId!)
        .order("opened_at", { ascending: false })
        .limit(20);

      if (error) throw new Error(friendlyErrorMessage(error));
      if (!shifts || shifts.length === 0) return [];

      // Aggregate orders per shift in a single query, then bucket client-side.
      // This avoids 20 round-trips (one per shift). Cheap because each org's
      // order set is small in early use.
      const earliest = shifts[shifts.length - 1].opened_at as string;
      const { data: orders } = await supabase
        .from("orders")
        .select("created_at, total_amount, status, cashier_id")
        .eq("cashier_id", cashierId!)
        .eq("status", "completed")
        .gte("created_at", earliest);

      const enriched: ShiftWithStats[] = shifts.map((s) => {
        const open = new Date(s.opened_at).getTime();
        const close = s.closed_at ? new Date(s.closed_at).getTime() : Infinity;
        const matched = (orders ?? []).filter((o) => {
          const t = new Date(o.created_at as string).getTime();
          return t >= open && t <= close;
        });
        return {
          ...(s as Shift),
          order_count: matched.length,
          total_revenue: matched.reduce(
            (sum, o) => sum + Number(o.total_amount ?? 0),
            0
          ),
        };
      });

      return enriched;
    },
  });
}
