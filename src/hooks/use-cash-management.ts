"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type {
  CashMovement,
  Shift,
  ShiftSummary,
} from "@/types/database";

export const cashKeys = {
  all: ["cash_movements"] as const,
  byShift: (shiftId: string) => [...cashKeys.all, "shift", shiftId] as const,
  summary: (shiftId: string) => ["shifts", "summary", shiftId] as const,
  openShift: (cashierId: string) => ["shifts", "open", cashierId] as const,
  branchShifts: (branchId: string | null) =>
    ["shifts", "branch", branchId ?? "all"] as const,
};

/** Cash movements (pay-in / pay-out / drop / refund) for a single shift. */
export function useCashMovements(shiftId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!shiftId,
    queryKey: cashKeys.byShift(shiftId ?? ""),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cash_movements")
        .select("*, profiles:recorded_by(first_name, last_name)")
        .eq("shift_id", shiftId!)
        .order("created_at", { ascending: false });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as (CashMovement & {
        profiles: { first_name: string; last_name: string } | null;
      })[];
    },
  });
}

/** Live summary (expected cash, sales, etc.) for a shift. */
export function useShiftSummary(shiftId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!shiftId,
    queryKey: cashKeys.summary(shiftId ?? ""),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("shift_summary", {
        p_shift_id: shiftId!,
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as ShiftSummary;
    },
  });
}

/** The cashier's own currently-open shift (closed_at IS NULL) — or null. */
export function useOpenShift(cashierId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!cashierId,
    queryKey: cashKeys.openShift(cashierId ?? ""),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("shifts")
        .select("*")
        .eq("cashier_id", cashierId!)
        .is("closed_at", null)
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data as Shift | null) ?? null;
    },
    staleTime: 30_000,
  });
}

/** All shifts at a branch (or org-wide when branchId = null). */
export function useBranchShifts(branchId: string | null) {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);
  return useQuery({
    enabled: !!orgId,
    queryKey: cashKeys.branchShifts(branchId),
    queryFn: async () => {
      let q = supabase
        .from("shifts")
        .select(
          "*, profiles:cashier_id(first_name, last_name), branches(name)"
        )
        .order("opened_at", { ascending: false })
        .limit(50);
      if (branchId) q = q.eq("branch_id", branchId);
      const { data, error } = await q;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as (Shift & {
        profiles: { first_name: string; last_name: string } | null;
        branches: { name: string } | null;
      })[];
    },
  });
}
