"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useRoles } from "@/hooks/use-roles";
import { roleHasExpenses, type RoleRow } from "@/lib/auth/permissions";

/**
 * Can the person at the till open Expenses: their role includes it, or the
 * owner switched it on for them (profiles.can_manage_expenses, 00101).
 *
 * Only shows or hides the menu entry. The Expenses pages, their server
 * actions and the database all check again on every request. Re-read every
 * minute so a revoked grant disappears without a reload.
 */
export function useExpenseAccess(
  userId: string | null | undefined,
  role: string | null | undefined
): boolean {
  const supabase = useSupabase();
  const { data: customRoles } = useRoles();

  const { data: grant } = useQuery({
    queryKey: ["expense-access", userId],
    enabled: !!userId,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      // "*": before migration 00101 the column doesn't exist.
      const { data, error } = await supabase.from("profiles").select("*").eq("id", userId!).maybeSingle();
      if (error || !data) return false;
      return Boolean((data as { can_manage_expenses?: boolean }).can_manage_expenses);
    },
  });

  return !!grant || roleHasExpenses(role, (customRoles ?? null) as RoleRow[] | null);
}
