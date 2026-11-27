"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { AdjustmentReason, StockAdjustment } from "@/types/database";

export type StockMovementFilters = {
  branch_id?: string;
  product_id?: string;
  reason?: AdjustmentReason;
  date_from?: string;
  date_to?: string;
};

export type StockMovementRow = StockAdjustment & {
  products: { name: string; unit: string } | null;
  branches: { name: string } | null;
  profiles: { first_name: string; last_name: string } | null;
};

export function useStockMovements(filters: StockMovementFilters = {}) {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: ["stock_movements", filters],
    queryFn: async () => {
      let q = supabase
        .from("stock_adjustments")
        .select(
          "*, products(name, unit), branches(name), profiles:adjusted_by(first_name, last_name)"
        )
        .order("created_at", { ascending: false })
        .limit(500);

      if (filters.branch_id) q = q.eq("branch_id", filters.branch_id);
      if (filters.product_id) q = q.eq("product_id", filters.product_id);
      if (filters.reason) q = q.eq("reason", filters.reason);
      if (filters.date_from) q = q.gte("created_at", filters.date_from);
      if (filters.date_to)
        q = q.lte("created_at", `${filters.date_to}T23:59:59`);

      const { data, error } = await q;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as StockMovementRow[];
    },
  });
}
