"use server";

import { createClient } from "@/lib/supabase/server";
import { loadAdminSession } from "@/lib/admin/guard";
import { hashRecoveryCode } from "@/lib/admin/mfa";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type VerifyMfaResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Verify a TOTP code from the user's authenticator. On success touches
 * platform_admins.last_mfa_at so the 4-hour freshness window resets.
 *
 * The Supabase session needs to remain at AAL2 — we re-issue a fresh
 * challengeAndVerify each time so even within the same Supabase session
 * the customer-visible "MFA fresh" state gets reset to *now*.
 */
export async function verifyTotpAction(
  factorId: string,
  code: string
): Promise<VerifyMfaResult> {
  const cleanCode = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, error: "Enter the 6-digit code from your authenticator." };
  }

  const supabase = await createClient();
  const admin = await loadAdminSession();
  if (!admin) {
    return { ok: false, error: "Not signed in as a platform admin." };
  }

  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId,
    code: cleanCode,
  });
  if (error) {
    return {
      ok: false,
      error: "That code didn't match. Codes refresh every 30 seconds, so try again.",
    };
  }

  const { error: touchError } = await supabase.rpc("platform_admin_touch_mfa");
  if (touchError) {
    console.error("[verify-mfa] touch failed:", touchError);
    return {
      ok: false,
      error: friendlyErrorMessage(
        touchError,
        "We couldn't finish signing you in. Please try again."
      ),
    };
  }

  return { ok: true };
}

/**
 * Consume one recovery code in lieu of a TOTP challenge.
 *
 * The plaintext is hashed server-side using the same pepper used at
 * issue time; matching hashes are flipped to `used_at = now()` in a
 * SECURITY DEFINER RPC. On success we mark MFA fresh.
 *
 * Note: using a recovery code does NOT elevate the Supabase session
 * to AAL2. That means RLS policies that rely on AAL2 (none right now,
 * but if added later) won't see this session as MFA-verified. The
 * `last_mfa_at` column we maintain ourselves IS updated, which is
 * what the admin layout checks.
 */
export async function consumeRecoveryCodeAction(
  code: string
): Promise<VerifyMfaResult> {
  const cleanCode = code.trim();
  if (cleanCode.length < 6) {
    return { ok: false, error: "Enter one of your saved recovery codes." };
  }

  const supabase = await createClient();
  const admin = await loadAdminSession();
  if (!admin) {
    return { ok: false, error: "Not signed in as a platform admin." };
  }

  const hash = hashRecoveryCode(cleanCode);
  const { data, error } = await supabase.rpc(
    "platform_admin_consume_recovery_code",
    { p_hash: hash }
  );
  if (error) {
    console.error("[verify-mfa] recovery code failed:", error);
    return {
      ok: false,
      error: friendlyErrorMessage(
        error,
        "We couldn't verify that recovery code. Please try again."
      ),
    };
  }
  if (!data) {
    return {
      ok: false,
      error:
        "That recovery code isn't valid (already used or never issued). Each code works only once.",
    };
  }

  const { error: touchError } = await supabase.rpc("platform_admin_touch_mfa");
  if (touchError) {
    console.error("[verify-mfa] touch failed:", touchError);
    return {
      ok: false,
      error: friendlyErrorMessage(
        touchError,
        "We couldn't finish signing you in. Please try again."
      ),
    };
  }

  return { ok: true };
}
