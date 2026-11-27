import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import type { SupportSession } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

/**
 * Server-only helpers for support sessions (00046).
 *
 * Lifecycle is split across three modules:
 *   - `./session-constants.ts`     — constants (importable from client)
 *   - `./support-sessions.ts`      — this file: server helpers + `requireSupportSession`
 *   - `./support-sessions-actions.ts` — `"use server"` open/close actions
 *
 * Client form components import:
 *   - actions from `support-sessions-actions.ts`
 *   - constants from `session-constants.ts`
 * They never reach into this module — it pulls in `next/headers` via
 * createClient.
 */

// Re-export constants for the convenience of server callers that want
// everything from a single import. (Client code must import from
// `session-constants.ts` directly.)
export {
  SUPPORT_SESSION_DEFAULT_MINUTES,
  SUPPORT_SESSION_MAX_MINUTES,
  SUPPORT_SESSION_MIN_MINUTES,
} from "@/lib/admin/session-constants";

/** Per-request memoised loader for the admin's currently-active session. */
export const loadActiveSupportSession = cache(
  async (): Promise<SupportSession | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("active_support_session");
    if (error || !data) return null;
    const session = Array.isArray(data) ? data[0] : data;
    return (session as SupportSession | null) ?? null;
  }
);

/**
 * Page guard: ensure the caller has an active session targeting
 * `orgId`. If not, redirect to the org's subscription detail page
 * (where they can start one). Use at the top of any admin page that
 * reads tenant PII for a specific org.
 */
export async function requireSupportSession(orgId: string) {
  const ctx = await requirePlatformAdmin();
  const session = await loadActiveSupportSession();
  if (!session || session.target_org_id !== orgId) {
    redirect(adminPath(`/subscriptions/${orgId}?support=required`));
  }
  return { ...ctx, supportSession: session };
}
