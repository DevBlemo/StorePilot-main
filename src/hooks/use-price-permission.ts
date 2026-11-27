"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useRoles } from "@/hooks/use-roles";
import {
  canAdjustPrices,
  canSellBelowCost,
  type RoleRow,
} from "@/lib/auth/permissions";

/**
 * What the person serving at the till may do with prices: change them at
 * all (role grant or the owner's individual grant), and go below cost.
 *
 * Only hides or shows the control — processCheckout enforces the same rules.
 * The grant is cached for the session, so a till that drops offline after
 * the cashier punched in keeps the permission it had.
 */
export function usePricePermission(
  userId: string | null | undefined,
  role: string | null | undefined
) {
  const supabase = useSupabase();
  const { data: customRoles } = useRoles();

  const { data: grant } = useQuery({
    queryKey: ["price-permission", userId],
    enabled: !!userId,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("can_apply_discounts")
        .eq("id", userId!)
        .maybeSingle();
      // Before migration 00088 the column doesn't exist — no individual grant.
      if (error) return false;
      return Boolean(data?.can_apply_discounts);
    },
  });

  const roles = (customRoles ?? null) as RoleRow[] | null;
  return {
    canAdjust: canAdjustPrices(role, roles, grant ?? false),
    belowCost: canSellBelowCost(role, roles),
  };
}
