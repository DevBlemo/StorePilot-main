"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import {
  SUPPORT_SESSION_DEFAULT_MINUTES,
  SUPPORT_SESSION_MAX_MINUTES,
  SUPPORT_SESSION_MIN_MINUTES,
} from "@/lib/admin/session-constants";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { SupportSession } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

/**
 * Support-session server actions (00046).
 *
 * Top-level `"use server"` means every export here is callable from
 * client components as a remote action. Constants must live elsewhere
 * (Next.js forbids non-async exports from `"use server"` files), so
 * see `session-constants.ts`.
 */

export type SupportSessionActionResult<T = void> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string };

/**
 * Open a support session for a target org.
 * Validates support tier + reason + duration server-side. The
 * underlying RPC re-validates so a tampered client can't bypass.
 */
export async function openSupportSessionAction(
  targetOrgId: string,
  reason: string,
  durationMinutes: number = SUPPORT_SESSION_DEFAULT_MINUTES
): Promise<SupportSessionActionResult<{ sessionId: string; expiresAt: string }>> {
  const { supabase } = await requirePlatformAdmin();

  const trimmed = reason?.trim() ?? "";
  if (trimmed.length < 5) {
    return {
      ok: false,
      error: "Reason must be at least 5 characters (the customer can see this).",
    };
  }

  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < SUPPORT_SESSION_MIN_MINUTES ||
    durationMinutes > SUPPORT_SESSION_MAX_MINUTES
  ) {
    return {
      ok: false,
      error: `Duration must be between ${SUPPORT_SESSION_MIN_MINUTES} and ${SUPPORT_SESSION_MAX_MINUTES} minutes.`,
    };
  }

  const { data, error } = await supabase.rpc("admin_open_support_session", {
    p_target_org_id: targetOrgId,
    p_reason: trimmed,
    p_duration_minutes: durationMinutes,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath(), "layout");
  revalidatePath(adminPath(`/subscriptions/${targetOrgId}`));

  const session = data as SupportSession;
  return {
    ok: true,
    message: "Support session opened.",
    data: { sessionId: session.id, expiresAt: session.expires_at },
  };
}

/**
 * Close a support session early. Own-session by default; superadmin
 * can force-close anyone's via the RPC.
 */
export async function closeSupportSessionAction(
  sessionId: string,
  endedReason?: string
): Promise<SupportSessionActionResult> {
  const { supabase } = await requirePlatformAdmin();

  const { data, error } = await supabase.rpc("admin_close_support_session", {
    p_session_id: sessionId,
    p_ended_reason: endedReason?.trim() || null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  const closed = data as SupportSession;
  revalidatePath(adminPath(), "layout");
  revalidatePath(adminPath(`/subscriptions/${closed.target_org_id}`));
  return { ok: true, message: "Support session closed." };
}
