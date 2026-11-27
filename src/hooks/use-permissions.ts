"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import { useRoles } from "@/hooks/use-roles";
import { useSupabase } from "@/hooks/use-supabase";
import { useServerPermissions } from "@/components/providers/server-permissions";
import {
  applyIndividualGrants,
  resolvePermissions,
  ORG_ADMIN_ROLES,
  type IndividualGrants,
  type RolePermissions,
} from "@/lib/auth/permissions";

/**
 * Permission keys — these map to what's stored in custom_roles.permissions
 *
 * POS permissions:
 *   accept_payments, apply_discounts, change_taxes, open_cash_drawer,
 *   view_receipts, perform_refunds, reprint_receipts, manage_items,
 *   view_cost, change_settings
 *
 * Back Office permissions:
 *   view_sales_reports, cancel_receipts, bo_manage_items, bo_view_cost,
 *   manage_employees, manage_customers, manage_features, manage_billing,
 *   manage_payment_types, manage_loyalty, manage_taxes, manage_pos_devices
 */

// Map sidebar routes to required permissions
export const routePermissions: Record<string, string | null> = {
  "/overview": null, // everyone can see overview
  "/products": "bo_manage_items",
  "/inventory": "bo_manage_items",
  "/customers": "manage_customers",
  "/orders": "view_sales_reports",
  "/invoices": "manage_invoices",
  // Specific expense routes must come before the "/expenses" catch-all —
  // canAccess() takes the first match in insertion order.
  "/expenses/categories": "manage_expense_budgets",
  "/expenses/recurring": "manage_expenses",
  "/expenses/budgets": "manage_expense_budgets",
  "/expenses/approvals": "approve_expenses",
  "/expenses": "view_expenses",
  "/shifts": "view_sales_reports",
  "/reports": "view_sales_reports",
  "/employees": "manage_employees",
  "/settings": "manage_features",
};

export type PermissionsResult = {
  isLoading: boolean;
  permissions: RolePermissions;
  /** Check if user has a specific back-office permission */
  hasBo: (key: string) => boolean;
  /** Check if user has a specific POS permission */
  hasPos: (key: string) => boolean;
  /** Check if user can access a given route */
  canAccess: (route: string) => boolean;
  /** The user's role name */
  roleName: string;
  /** Whether user has back office access at all */
  hasBackOffice: boolean;
  /** In the back office only through an individual grant (e.g. Expenses). */
  grantOnly: boolean;
  /** Whether user has POS access at all */
  hasPOS: boolean;
  /**
   * True for admin/manager/super_admin — the same set that the DB's
   * is_org_admin() function gates against. Use for destructive/org-wide
   * actions like adding branches, changing billing, etc.
   */
  isOrgAdmin: boolean;
};

/**
 * Hook that returns the current user's resolved permissions.
 *
 * Resolves through `lib/auth/permissions.resolvePermissions` so server-side
 * gates (dashboard layout) and client-side gates (this hook) always agree.
 */
export function usePermissions(): PermissionsResult {
  const realRole = useAuthStore((s) => s.user?.role ?? "cashier");
  const impersonatedRole = useAuthStore((s) => s.impersonatedRole);
  // When the Owner has activated "View as ___", resolve permissions for
  // that role instead. Server-side authorisation (RLS, server actions) is
  // unaffected — this is purely a client-side preview of what the chosen
  // role would see.
  const userRole = impersonatedRole ?? realRole;
  const { data: customRoles, isLoading } = useRoles();
  const grants = useOwnGrants(!impersonatedRole);

  const server = useServerPermissions();

  const permissions = useMemo<RolePermissions>(() => {
    // "View as" previews the role alone, without this person's own grants.
    const own = applyIndividualGrants(resolvePermissions(userRole, customRoles), impersonatedRole ? null : grants);
    // A cashier let into Expenses on someone else's till: the server says
    // who is really at the keyboard. Never widen, only narrow to that.
    if (!impersonatedRole && server?.grant_only && !own.grant_only) {
      return {
        pos_enabled: own.pos_enabled && server.pos_enabled,
        back_office_enabled: own.back_office_enabled && server.back_office_enabled,
        pos: own.pos.filter((p) => server.pos.includes(p)),
        back_office: own.back_office.filter((p) => server.back_office.includes(p)),
        grant_only: true,
      };
    }
    return own;
  }, [customRoles, userRole, impersonatedRole, grants, server]);

  const hasBo = (key: string) =>
    permissions.back_office_enabled && permissions.back_office.includes(key);

  const hasPos = (key: string) =>
    permissions.pos_enabled && permissions.pos.includes(key);

  const canAccess = (route: string) => {
    // In the back office only through an individual grant: no Home page.
    if (permissions.grant_only && route === "/overview") return false;
    // Find the matching route permission
    const matchingRoute = Object.keys(routePermissions).find(
      (r) => route === r || route.startsWith(r + "/")
    );

    if (!matchingRoute) return true; // unknown route = allow
    const requiredPerm = routePermissions[matchingRoute];
    if (requiredPerm === null) return true; // null = no permission needed
    return hasBo(requiredPerm);
  };

  return {
    isLoading,
    permissions,
    hasBo,
    hasPos,
    canAccess,
    roleName: userRole,
    hasBackOffice: permissions.back_office_enabled,
    grantOnly: !!permissions.grant_only,
    hasPOS: permissions.pos_enabled,
    // isOrgAdmin reflects the REAL role — never the impersonation. That
    // way the "View as" toggle itself stays gated to actual admins, and
    // an impersonated session can't escalate.
    isOrgAdmin: ORG_ADMIN_ROLES.has(realRole.toLowerCase()),
  };
}

/**
 * The signed-in person's individual grants (profiles.can_manage_expenses,
 * 00101). Starts from the profile loaded with the page and is re-read every
 * minute and whenever the window regains focus, so a revoked grant hides
 * the module without a reload. The server checks it on every request
 * regardless; this only keeps the menu honest.
 */
function useOwnGrants(enabled: boolean): IndividualGrants {
  const supabase = useSupabase();
  const userId = useAuthStore((s) => s.user?.id);
  const initial = useAuthStore((s) => s.user?.can_manage_expenses);

  const { data } = useQuery({
    queryKey: ["own-grants", userId],
    enabled: enabled && !!userId,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<IndividualGrants> => {
      // "*": before migration 00101 the column doesn't exist.
      const { data, error } = await supabase.from("profiles").select("*").eq("id", userId!).maybeSingle();
      if (error || !data) return { can_manage_expenses: false };
      return { can_manage_expenses: !!(data as IndividualGrants).can_manage_expenses };
    },
  });

  return useMemo(
    () => ({ can_manage_expenses: data ? !!data.can_manage_expenses : !!initial }),
    [data, initial]
  );
}
