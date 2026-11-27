import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ImpersonationSession } from "@/types/database";

/**
 * Server-only helpers for admin impersonation (00047).
 *
 * Sibling files (also see support-sessions for the same shape):
 *   - `./session-constants.ts`       — duration constants (client-safe)
 *   - `./impersonation.ts`           — this file: server helpers
 *   - `./impersonation-actions.ts`   — `"use server"` start/end actions
 *
 * Client components import the actions + constants. They never reach
 * into this module — it transitively pulls in `next/headers` through
 * createClient.
 */

// Re-export constants for server callers that want everything from one
// import. Client code must import directly from `session-constants.ts`.
export {
  IMPERSONATION_DEFAULT_MINUTES,
  IMPERSONATION_MIN_MINUTES,
  IMPERSONATION_MAX_MINUTES,
} from "@/lib/admin/session-constants";

/**
 * Look up the currently-active impersonation rows for the caller (an
 * admin can have at most one). Used by the admin layout + UI.
 */
export async function loadActiveImpersonations(): Promise<
  ImpersonationSession[]
> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("impersonation_sessions")
    .select("*")
    .is("ended_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("started_at", { ascending: false });
  return (data as ImpersonationSession[] | null) ?? [];
}
