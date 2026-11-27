import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { MFA_FRESHNESS_MS } from "@/lib/admin/mfa";
import { adminPath } from "@/lib/admin/paths";
import type { PlatformAdminRole } from "@/types/database";

/**
 * Platform-admin guard for the /admin/* surface.
 *
 * Platform admins are the founder (and any future ops staff) — listed
 * in `public.platform_admins`. They are *decoupled* from tenant roles:
 * a customer org cannot grant platform-admin status, no matter how many
 * `super_admin` roles they hand out internally.
 *
 * Role tiers (00042):
 *   viewer < support < admin < superadmin
 *
 * The DB-side `is_platform_admin()` returns TRUE for any tier — that's
 * the read-access gate (RLS). For write actions, every admin_* RPC
 * additionally checks `platform_admin_at_least(...)` for the right
 * tier. The TS guards here mirror that for redirect-style page guards.
 */

export type AdminSession = {
  userId: string;
  email: string | null;
  role: PlatformAdminRole;
  /** ms since epoch of most recent TOTP verification, or null if never. */
  lastMfaAt: number | null;
};

/** Result of the MFA freshness gate — drives where the layout sends the user. */
export type AdminMfaState =
  | { ok: true; admin: AdminSession }
  | { ok: false; reason: "not_authenticated" }
  | { ok: false; reason: "not_admin" }
  | { ok: false; reason: "no_factor" }
  | { ok: false; reason: "stale_mfa"; admin: AdminSession };

const ROLE_RANK: Record<PlatformAdminRole, number> = {
  viewer: 0,
  support: 10,
  admin: 20,
  superadmin: 30,
};

/** True if `role` is at or above `minimum` in the platform-admin hierarchy. */
export function roleAtLeast(
  role: PlatformAdminRole | null | undefined,
  minimum: PlatformAdminRole
): boolean {
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

/**
 * Per-request memoised loader. Returns the admin session if the caller
 * is a platform admin; null otherwise. React.cache dedupes per render.
 */
export const loadAdminSession = cache(
  async (): Promise<AdminSession | null> => {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    const { data } = await supabase
      .from("platform_admins")
      .select("user_id, email, role, last_mfa_at")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!data) return null;
    return {
      userId: data.user_id as string,
      email: (data.email as string | null) ?? user.email ?? null,
      role: (data.role as PlatformAdminRole) ?? "viewer",
      lastMfaAt: data.last_mfa_at
        ? new Date(data.last_mfa_at as string).getTime()
        : null,
    };
  }
);

/**
 * Check whether the current admin has at least one verified TOTP factor.
 * Supabase manages MFA factors in auth.mfa_factors; we read via the
 * supabase-js helper which returns only the caller's own factors.
 *
 * React.cache'd so layouts + page checks share one round-trip per render.
 */
export const adminHasTotpFactor = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error || !data) return false;
  // `data.totp` is already filtered by Supabase to verified factors.
  return (data.totp ?? []).length > 0;
});

/**
 * The single source of truth for "should this admin see /admin/* right now?"
 * Composed of:
 *   1. Authenticated to Supabase
 *   2. Listed in platform_admins
 *   3. Has at least one verified TOTP factor
 *   4. Verified TOTP within the last 4 hours (MFA_FRESHNESS_MS)
 *
 * The layout reads this and redirects accordingly; auth pages read it
 * to know whether to skip ahead (e.g. /admin/login redirects to /admin
 * when the user is already fully verified).
 */
export async function evaluateAdminMfa(): Promise<AdminMfaState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "not_authenticated" };

  const admin = await loadAdminSession();
  if (!admin) return { ok: false, reason: "not_admin" };

  const hasFactor = await adminHasTotpFactor();
  if (!hasFactor) return { ok: false, reason: "no_factor" };

  const now = Date.now();
  const fresh =
    admin.lastMfaAt !== null && now - admin.lastMfaAt <= MFA_FRESHNESS_MS;
  if (!fresh) return { ok: false, reason: "stale_mfa", admin };

  return { ok: true, admin };
}

/** Convenience: just the boolean check. */
export async function isPlatformAdmin(): Promise<boolean> {
  return (await loadAdminSession()) !== null;
}

/**
 * Pre-MFA guard: signed in and listed as a platform admin, MFA NOT yet
 * required. ONLY for the MFA pages themselves (setup-mfa, verify-mfa),
 * which exist to make the session fresh. Everything else uses
 * requirePlatformAdmin(), which demands fresh MFA.
 */
export async function requirePlatformAdminPreMfa() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(adminPath("/login"));

  const session = await loadAdminSession();
  if (!session) redirect("/overview");

  return { supabase, user, admin: session };
}

/**
 * The default admin guard for pages, server actions and helpers: signed in,
 * a platform admin, AND MFA verified within the freshness window.
 *
 * It used to stop at "is a platform admin", so a server action — callable
 * directly, without loading the page whose layout checks MFA — ran for a
 * password-only session. Making the default strict means a new action is
 * protected without anyone remembering to opt in. Migration 00089 applies
 * the same rule inside the database.
 */
export async function requirePlatformAdmin() {
  return requireAdminMFA();
}

/**
 * Full admin gate — auth + platform_admin + verified TOTP + fresh MFA
 * within the last 4 hours. Use at the top of every protected admin
 * page / layout.
 *
 * Routes non-passes to the right next step:
 *   not authenticated        → /admin/login
 *   not a platform admin     → /overview
 *   no TOTP factor           → /admin/setup-mfa
 *   stale MFA (>4h)          → /admin/verify-mfa
 */
export async function requireAdminMFA() {
  const supabase = await createClient();
  const state = await evaluateAdminMfa();

  switch (state.ok ? "ok" : state.reason) {
    case "ok": {
      // Discriminated union narrowing: state.ok === true here.
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) redirect(adminPath("/login"));
      return {
        supabase,
        user,
        admin: (state as { ok: true; admin: AdminSession }).admin,
      };
    }
    case "not_authenticated":
      redirect(adminPath("/login"));
    case "not_admin":
      redirect("/overview");
    case "no_factor":
      redirect(adminPath("/setup-mfa"));
    case "stale_mfa":
      redirect(adminPath("/verify-mfa"));
  }

  // Unreachable — switch is exhaustive.
  redirect(adminPath("/login"));
}

/**
 * Tier-gated guard. Use at the top of any page or server action that
 * requires more than viewer access. Sends users lacking the tier back
 * to /admin (the overview is fine for all admins).
 *
 * `redirectTo` defaults to /admin — change it for action handlers that
 * shouldn't redirect but instead surface a friendly error to the form.
 */
export async function requireAdminRole(minimum: PlatformAdminRole) {
  const ctx = await requireAdminMFA();
  if (!roleAtLeast(ctx.admin.role, minimum)) {
    redirect(adminPath());
  }
  return ctx;
}

/**
 * Server-action variant — returns a discriminated result instead of
 * redirecting, so action handlers can include the failure reason in
 * their response payload.
 */
export async function assertAdminRole(
  minimum: PlatformAdminRole
): Promise<
  | { ok: true; admin: AdminSession }
  | { ok: false; error: string; code: "not_admin" | "insufficient_role" | "stale_mfa" }
> {
  const session = await loadAdminSession();
  if (!session) {
    return {
      ok: false,
      error: "Platform admin access required",
      code: "not_admin",
    };
  }
  // Same freshness rule as the layout: an action is callable directly, so
  // it can't rely on the page having checked MFA.
  if (
    session.lastMfaAt === null ||
    Date.now() - session.lastMfaAt > MFA_FRESHNESS_MS
  ) {
    return {
      ok: false,
      error: "Your admin verification has expired. Enter your authenticator code again.",
      code: "stale_mfa",
    };
  }
  if (!roleAtLeast(session.role, minimum)) {
    return {
      ok: false,
      error: `This action requires the '${minimum}' tier or higher (you are '${session.role}').`,
      code: "insufficient_role",
    };
  }
  return { ok: true, admin: session };
}
