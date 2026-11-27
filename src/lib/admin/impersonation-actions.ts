"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { createServiceRoleClient } from "@/lib/admin/service-client";
import {
  signImpersonationTicket,
  verifyImpersonationTicket,
} from "@/lib/admin/impersonation-ticket";
import {
  IMPERSONATION_DEFAULT_MINUTES,
  IMPERSONATION_MIN_MINUTES,
  IMPERSONATION_MAX_MINUTES,
} from "@/lib/admin/session-constants";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { ImpersonationSession } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

async function resolveSiteUrl(): Promise<string> {
  const h = await headers();
  const host = h.get("host");
  if (host) {
    const proto =
      h.get("x-forwarded-proto") ??
      (host.startsWith("localhost") ? "http" : "https");
    return `${proto}://${host}`;
  }
  return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
}

/**
 * Impersonation server actions (00047).
 *
 * Top-level `"use server"` means every export here is callable from
 * client components. Non-async exports aren't allowed in this file —
 * see `session-constants.ts` for the duration values.
 *
 *   1. `startImpersonationAction` — RPC creates the audit row, then we
 *      use the service-role client to ask Supabase for a magic-link URL.
 *      Admin opens that URL in an incognito window to view as the user.
 *
 *   2. `endImpersonationAction` — closes the audit row. The
 *      target-user's Supabase session lives independently; admin should
 *      sign out in the incognito window when done.
 */

export type ImpersonationResult<T = void> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string };

export async function startImpersonationAction(
  targetUserId: string,
  reason: string,
  durationMinutes: number = IMPERSONATION_DEFAULT_MINUTES
): Promise<
  ImpersonationResult<{
    sessionId: string;
    magicLinkUrl: string;
    expiresAt: string;
  }>
> {
  const { supabase } = await requirePlatformAdmin();

  const trimmed = reason?.trim() ?? "";
  if (trimmed.length < 10) {
    return {
      ok: false,
      error:
        "Reason must be at least 10 characters (visible to the customer in their audit log).",
    };
  }
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < IMPERSONATION_MIN_MINUTES ||
    durationMinutes > IMPERSONATION_MAX_MINUTES
  ) {
    return {
      ok: false,
      error: `Duration must be ${IMPERSONATION_MIN_MINUTES} to ${IMPERSONATION_MAX_MINUTES} minutes.`,
    };
  }

  // 1. Create the impersonation row (also enforces tier + active
  //    support session + reason + duration in the SQL guards).
  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "admin_start_impersonation",
    {
      p_target_user_id: targetUserId,
      p_reason: trimmed,
      p_duration_minutes: durationMinutes,
    }
  );
  if (rpcError) return { ok: false, error: friendlyErrorMessage(rpcError) };

  const session = rpcData as ImpersonationSession;

  // 2. Build our own interstitial URL — NOT a raw Supabase magic-link URL.
  //
  //    We used to return `linkData.properties.action_link` (a Supabase
  //    `/auth/v1/verify?token=...` URL). Chrome address-bar preview /
  //    Safe Browsing scanners / corporate mail inspectors reliably
  //    prefetch that URL, which consumes the single-use token BEFORE the
  //    admin's actual click lands → "One-time token not found" error
  //    every time. See `impersonation-ticket.ts` for the full write-up.
  //
  //    New flow: return `/impersonate/<ticket>` where the ticket is HMAC
  //    signed. A GET on that route just renders an interstitial page
  //    (prefetch-safe — no auth mutation). Only the "Start" button's POST
  //    calls consumeImpersonationTicketAction, which THEN generates +
  //    verifies the Supabase link server-side. The raw Supabase token
  //    never touches the browser.
  const ticket = signImpersonationTicket(session.id);
  const siteUrl = await resolveSiteUrl();
  const impersonateUrl = `${siteUrl}/impersonate/${ticket}`;

  revalidatePath(adminPath(`/subscriptions/${session.target_org_id}`));

  return {
    ok: true,
    message: "Impersonation session opened.",
    data: {
      sessionId: session.id,
      // Field name kept for backward-compat with existing dialog code.
      magicLinkUrl: impersonateUrl,
      expiresAt: session.expires_at,
    },
  };
}

// ─── Consume a signed impersonation ticket (POST from interstitial) ─────────
//
// Form-action shape (accepts the ticket bound via .bind(), receives the
// FormData argument but doesn't need it). Always redirects — either to
// /overview on success or back to the interstitial with ?error=… on
// failure. Never returns a result object, which keeps the type compatible
// with React's <form action={...}> prop.

export async function consumeImpersonationTicketAction(
  ticket: string
): Promise<never> {
  const bail = (code: string): never => {
    redirect(`/impersonate/${encodeURIComponent(ticket)}?error=${code}`);
  };

  const check = verifyImpersonationTicket(ticket);
  if (!check.ok) bail(check.reason === "expired" ? "expired" : "invalid");

  const service = createServiceRoleClient();

  const { data: sessionRow, error: sessionErr } = await service
    .from("impersonation_sessions")
    .select("*")
    .eq("id", (check as { ok: true; sessionId: string }).sessionId)
    .maybeSingle();

  if (sessionErr || !sessionRow) bail("not_found");
  const session = sessionRow as ImpersonationSession & {
    metadata: Record<string, unknown>;
  };

  if (session.ended_at) bail("ended");
  if (new Date(session.expires_at).getTime() < Date.now()) bail("expired");
  if (session.metadata?.session_started_at) bail("already_used");

  const { data: userResp, error: userErr } =
    await service.auth.admin.getUserById(session.target_user_id);
  if (userErr || !userResp?.user?.email) bail("target_email_missing");

  // Generate the magic link JUST-IN-TIME and immediately exchange it for a
  // session on the request-scoped client. The token never touches the
  // browser — this call happens entirely server-side.
  const { data: linkData, error: linkError } =
    await service.auth.admin.generateLink({
      type: "magiclink",
      email: userResp!.user!.email!,
    });
  if (linkError || !linkData?.properties?.hashed_token) bail("link_failed");

  const supabase = await createClient();
  const { error: verifyErr } = await supabase.auth.verifyOtp({
    type: "magiclink",
    token_hash: linkData!.properties!.hashed_token!,
  });
  if (verifyErr) bail("session_failed");

  await service
    .from("impersonation_sessions")
    .update({
      metadata: {
        ...session.metadata,
        session_started_at: new Date().toISOString(),
      },
    })
    .eq("id", session.id);

  redirect("/overview");
}

/**
 * Explicitly end an impersonation audit row. The incognito window's
 * Supabase session is independent — closing this just stops the
 * audit clock.
 */
export async function endImpersonationAction(
  sessionId: string,
  endedReason?: string
): Promise<ImpersonationResult> {
  const { supabase } = await requirePlatformAdmin();

  const { data, error } = await supabase.rpc("admin_end_impersonation", {
    p_session_id: sessionId,
    p_ended_reason: endedReason?.trim() || null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  const closed = data as ImpersonationSession;
  revalidatePath(adminPath(`/subscriptions/${closed.target_org_id}`));
  return { ok: true, message: "Impersonation ended." };
}
