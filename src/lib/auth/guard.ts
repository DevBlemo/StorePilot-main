import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext, type SessionContext } from "@/lib/auth/session";
import {
  applyIndividualGrants,
  resolvePermissions,
  type IndividualGrants,
  type RolePermissions,
  type RoleRow,
} from "@/lib/auth/permissions";
import type { Profile } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

/**
 * Server-side RBAC for the dashboard.
 *
 * Effective-identity model
 * ─────────────────────────
 * The Supabase session belongs to the device-owner (the manager who unlocked
 * the tablet that morning). But a cashier can punch in via PIN and become
 * the *active* user of the device. From that moment on, every server-rendered
 * page should evaluate permissions against the cashier's role, not the
 * device-owner's — otherwise typing /overview into the URL leaks the manager's
 * dashboard.
 *
 * `loadGuardedSession` therefore reads `pos_device_sessions` (written by
 * verify_employee_pin → set_active_cashier) and, if present, resolves the
 * cashier's role + permissions. Falls back to the Supabase user's role when
 * no cashier is punched in.
 *
 * `requirePermission(perm)` and `assertPermission(perm)` use this effective
 * identity, so layout/page/server-action gates all agree.
 */

export type GuardedSession = SessionContext & {
  permissions: RolePermissions;
  /** The role being evaluated — active cashier's if punched in, else device-owner's. */
  effectiveRole: string | null;
  /** The user_id whose permissions are being applied. */
  effectiveUserId: string | null;
};

const NO_PERMISSIONS: RolePermissions = {
  pos_enabled: false,
  back_office_enabled: false,
  pos: [],
  back_office: [],
};

/** What both permission sets allow — never more than either. */
function intersectPermissions(a: RolePermissions, b: RolePermissions): RolePermissions {
  return {
    pos_enabled: a.pos_enabled && b.pos_enabled,
    back_office_enabled: a.back_office_enabled && b.back_office_enabled,
    pos: a.pos.filter((p) => b.pos.includes(p)),
    back_office: a.back_office.filter((p) => b.back_office.includes(p)),
    grant_only: !!(a.grant_only || b.grant_only),
  };
}

/**
 * Per-request memoized loader. React.cache() dedupes calls within a single
 * render pass, so the layout AND each page can both call this without
 * issuing extra DB round trips.
 */
export const loadGuardedSession = cache(async (): Promise<GuardedSession> => {
  const session = await getSessionContext();
  if (!session.user) {
    return {
      ...session,
      permissions: NO_PERMISSIONS,
      effectiveRole: null,
      effectiveUserId: null,
    };
  }

  const supabase = await createClient();

  const [rolesResult, deviceResult] = await Promise.all([
    supabase
      .from("custom_roles")
      .select("name, permissions")
      .eq("org_id", session.user.org_id),
    supabase
      .from("pos_device_sessions")
      .select("active_cashier_id")
      .eq("user_id", session.user.id)
      .maybeSingle(),
  ]);

  const roleRows = rolesResult.data as RoleRow[] | null;
  const activeCashierId = deviceResult.data?.active_cashier_id ?? null;

  let effectiveRole = session.user.role;
  let effectiveUserId = session.user.id;
  // The owner's individual grants (00101). Read with the profile on every
  // request, so revoking one takes effect on the next page or action.
  const ownGrants = session.user as unknown as IndividualGrants;
  let effectiveGrants: IndividualGrants | null = ownGrants;

  // If a cashier is punched in AND it's not the device-owner themselves,
  // their role replaces the session's for permission purposes. Cashier's
  // perms are always at least as restrictive as the device-owner's in
  // practice, but we defer to whatever the DB says rather than assuming.
  if (activeCashierId && activeCashierId !== session.user.id) {
    // "*" rather than naming can_manage_expenses: before migration 00101
    // that column doesn't exist, and naming it would lose the cashier.
    const { data: cashier } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", activeCashierId)
      .maybeSingle();

    if (cashier) {
      effectiveRole = cashier.role;
      effectiveUserId = cashier.id;
      effectiveGrants = cashier as IndividualGrants;
    }
  }

  // A punched-in cashier may only ever NARROW what the signed-in account can
  // do, never widen it. pos_device_sessions is writable by its own user, so
  // a cashier signed in with their own login could otherwise name the owner
  // as their "active cashier" and inherit the owner's back office. Taking the
  // intersection keeps the intended case (a cashier on a manager's tablet
  // gets the cashier's rights) and makes the escalation a no-op.
  const permissions =
    effectiveUserId === session.user.id
      ? applyIndividualGrants(resolvePermissions(effectiveRole, roleRows), ownGrants)
      : intersectPermissions(
          applyIndividualGrants(resolvePermissions(session.user.role, roleRows), ownGrants),
          applyIndividualGrants(resolvePermissions(effectiveRole, roleRows), effectiveGrants)
        );

  // The refund rule ("cashiers never refund") reads effectiveRole. If either
  // side is a cashier, report cashier, so naming a manager can't lift it.
  if (
    effectiveUserId !== session.user.id &&
    (session.user.role ?? "").toLowerCase() === "cashier"
  ) {
    effectiveRole = session.user.role;
  }

  return {
    ...session,
    permissions,
    effectiveRole,
    effectiveUserId,
  };
});

/**
 * Layout guard: ensures the caller is authenticated, has finished onboarding,
 * and the *effective* role has any back-office access. Use this in the
 * dashboard layout. Redirects:
 *  - /login if no session
 *  - /set-password if must_change_password
 *  - /terminal if no back-office access
 */
export async function requireBackOffice(): Promise<GuardedSession> {
  const ctx = await loadGuardedSession();

  if (!ctx.user || !ctx.organisation) {
    // Auth user exists but has no tenant profile. Two paths:
    //   * Platform admin → route to /admin (their actual home, no tenant
    //     needed). Common state after we cascade-delete the tenant that
    //     happened to contain their original profile.
    //   * Anyone else → sign out and bounce to /login. We race the signOut
    //     against a 2s timeout so a slow Supabase call can't hang the
    //     whole render forever — worst case the cookie stays until next
    //     /login request, no functional damage.
    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();

    if (authUser) {
      const { data: pa } = await supabase
        .from("platform_admins")
        .select("user_id")
        .eq("user_id", authUser.id)
        .maybeSingle();
      if (pa) {
        redirect(adminPath());
      }

      await Promise.race([
        supabase.auth.signOut(),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    }
    redirect("/login");
  }
  if (ctx.user.must_change_password) {
    redirect("/set-password");
  }
  if (!ctx.permissions.back_office_enabled) {
    redirect("/terminal");
  }
  return ctx;
}

/**
 * Page guard: requires a specific back-office permission on the effective
 * role. Run at the top of any page server component that handles privileged
 * data. Redirects to /overview if the user has back-office but lacks this
 * specific perm.
 */
export async function requirePermission(perm: string): Promise<GuardedSession> {
  const ctx = await requireBackOffice();
  if (!ctx.permissions.back_office.includes(perm)) {
    // Someone here only through an individual grant has no Home page.
    redirect(
      ctx.permissions.grant_only
        ? ctx.permissions.back_office.includes("view_expenses") ? "/expenses" : "/terminal"
        : "/overview"
    );
  }
  return ctx;
}

/**
 * For back-office pages with no single permission of their own (Home,
 * settings pages, detail pages). Someone in the back office only through an
 * individual grant (a cashier the owner let into Expenses) is sent to the
 * till, their home, which links to the module.
 */
export async function requireFullBackOffice(): Promise<GuardedSession> {
  const ctx = await requireBackOffice();
  if (ctx.permissions.grant_only) {
    // Their home is still the till (where sign-in lands them, via Home);
    // without a till, the module they were let into.
    redirect(
      ctx.permissions.pos_enabled || !ctx.permissions.back_office.includes("view_expenses")
        ? "/terminal"
        : "/expenses"
    );
  }
  return ctx;
}

/** Message shown whenever a cashier reaches a refund path. */
export const CASHIER_REFUND_DENIED =
  "Cashiers can't process refunds. Ask a manager to sign in at the till.";

/**
 * Refund guard, evaluated against the EFFECTIVE identity — the PIN cashier
 * punched in on the device, not the manager whose session the device runs
 * under. Checking the session user would let any cashier on a manager's
 * tablet refund as the manager.
 *
 * The cashier role is refused outright, whatever custom_roles grants it.
 * Every other role needs `perform_refunds` (till) or `cancel_receipts`
 * (back office). Migration 00087 enforces the cashier rule again in the
 * database, so a direct table write is refused too.
 */
export async function assertCanRefund(): Promise<
  | { ok: true; ctx: GuardedSession & { user: Profile } }
  | { ok: false; error: string }
> {
  const ctx = await loadGuardedSession();
  if (!ctx.user) return { ok: false, error: "Not authenticated" };
  if ((ctx.effectiveRole ?? "").toLowerCase() === "cashier") {
    return { ok: false, error: CASHIER_REFUND_DENIED };
  }
  // Same rule as canRoleRefund, read from the already-resolved permissions.
  const { pos, back_office } = ctx.permissions;
  if (!pos.includes("perform_refunds") && !back_office.includes("cancel_receipts")) {
    return { ok: false, error: "You don't have permission to process refunds" };
  }
  return { ok: true, ctx: ctx as GuardedSession & { user: Profile } };
}

/**
 * Server-action guard: returns a discriminated result instead of redirecting.
 * Action handlers can surface the error string back to the form.
 */
export async function assertPermission(
  perm: string
): Promise<{ ok: true; user: Profile } | { ok: false; error: string }> {
  const ctx = await loadGuardedSession();
  if (!ctx.user) return { ok: false, error: "Not authenticated" };
  if (ctx.user.must_change_password) {
    return { ok: false, error: "Password change required" };
  }
  if (!ctx.permissions.back_office_enabled) {
    return { ok: false, error: "Back-office access required" };
  }
  if (!ctx.permissions.back_office.includes(perm)) {
    return { ok: false, error: "You don't have permission to do that" };
  }
  return { ok: true, user: ctx.user };
}
