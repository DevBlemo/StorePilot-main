import "server-only";
import { requireAdminMFA, roleAtLeast } from "@/lib/admin/guard";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { PlatformAdminRole } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

export type AdminWriteResult<T> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; code?: AdminWriteErrorCode };

export type AdminWriteErrorCode =
  | "not_admin"
  | "stale_mfa"
  | "insufficient_role"
  | "no_session"
  | "wrong_org_session"
  | "rpc_error";

interface AdminWriteOptions {
  /** Minimum platform-admin tier required. Defaults to 'support'. */
  tier?: PlatformAdminRole;
  /**
   * Target org for the write. The caller must have an active support
   * session pointing at this org — the DB-side RPC re-checks too, but
   * we short-circuit here for a friendlier error.
   */
  orgId: string;
}

interface AdminWriteContext {
  supabase: SupabaseClient;
  adminUserId: string;
}

/**
 * Shared wrapper for every admin-initiated tenant-data write.
 *
 * Composes the three guards that every such write needs:
 *
 *   1. requireAdminMFA() — auth + platform_admin + verified TOTP + fresh MFA
 *   2. Tier check against `options.tier` (default: 'support')
 *   3. Active support session for `options.orgId`
 *
 * The wrapper then invokes `fn` with the admin's supabase client (which
 * carries their session, so the RPCs see auth.uid() correctly) and
 * normalises any thrown error into the discriminated result shape.
 *
 * RPCs called inside `fn` re-verify everything — this wrapper is for
 * fast-fail UX and consistent error envelopes, not the security boundary.
 *
 * Audit logging happens inside the RPCs (via record_platform_audit), so
 * there's nothing to log here.
 */
export async function withAdminWrite<T>(
  options: AdminWriteOptions,
  fn: (ctx: AdminWriteContext) => Promise<AdminWriteResult<T>>
): Promise<AdminWriteResult<T>> {
  const tier: PlatformAdminRole = options.tier ?? "support";

  // requireAdminMFA redirects on failure — for server actions called
  // from a client component the redirect would surface as a Next.js
  // navigation, which is acceptable: the admin should not see a
  // write button if they're not authenticated to use it.
  const { supabase, admin } = await requireAdminMFA();

  if (!roleAtLeast(admin.role, tier)) {
    return {
      ok: false,
      code: "insufficient_role",
      error: `This action requires the '${tier}' tier or higher (you are '${admin.role}').`,
    };
  }

  const session = await loadActiveSupportSession();
  if (!session) {
    return {
      ok: false,
      code: "no_session",
      error: "Open a support session for this organisation before making changes.",
    };
  }
  if (session.target_org_id !== options.orgId) {
    return {
      ok: false,
      code: "wrong_org_session",
      error: "Your active support session is for a different organisation.",
    };
  }

  try {
    return await fn({ supabase, adminUserId: admin.userId });
  } catch (err) {
    console.error("[withAdminWrite] action threw:", err);
    return {
      ok: false,
      code: "rpc_error",
      error: friendlyErrorMessage(
        err,
        "That action couldn't be completed. Please try again."
      ),
    };
  }
}
