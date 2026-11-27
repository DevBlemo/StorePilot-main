"use server";

import { createClient } from "@/lib/supabase/server";
import { loadAdminSession } from "@/lib/admin/guard";
import { generateRecoveryCodes, hashRecoveryCode } from "@/lib/admin/mfa";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type VerifyEnrolmentResult =
  | { ok: true; recoveryCodes: string[] }
  | { ok: false; error: string };

/**
 * Verify the TOTP code the user typed during enrolment. On success:
 *   1. Mark the factor as verified (Supabase does this for us).
 *   2. Generate fresh recovery codes, hash them with the deployment
 *      pepper, persist to platform_admin_recovery_codes.
 *   3. Touch platform_admins.last_mfa_at so the 4-hour freshness window
 *      starts from now — the user can go straight to /admin without an
 *      immediate re-challenge.
 *   4. Return the PLAINTEXT recovery codes to the caller. The plaintext
 *      lives only in this request's response body — they're never
 *      re-derivable from the stored hashes.
 */
export async function verifyAdminEnrolmentAction(
  factorId: string,
  code: string
): Promise<VerifyEnrolmentResult> {
  const cleanCode = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, error: "Enter the 6-digit code from your authenticator app." };
  }

  const supabase = await createClient();
  const admin = await loadAdminSession();
  if (!admin) {
    return { ok: false, error: "Not signed in as a platform admin." };
  }

  // Supabase's challengeAndVerify wraps the two-step challenge/verify
  // flow. On success the factor flips from 'unverified' to 'verified'
  // and the session is elevated to AAL2.
  const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
    factorId,
    code: cleanCode,
  });

  if (verifyError) {
    return {
      ok: false,
      error: "That code didn't match. Try again. Codes refresh every 30 seconds.",
    };
  }

  // Generate + persist recovery codes.
  const plaintext = generateRecoveryCodes();
  const hashes = plaintext.map(hashRecoveryCode);

  const { error: issueError } = await supabase.rpc(
    "platform_admin_issue_recovery_codes",
    { p_hashes: hashes }
  );
  if (issueError) {
    console.error("[setup-mfa] issue recovery codes failed:", issueError);
    return {
      ok: false,
      error: friendlyErrorMessage(
        issueError,
        "We couldn't save your recovery codes. Please try again."
      ),
    };
  }

  // Mark the MFA window fresh — same RPC the verify-mfa challenge uses.
  const { error: touchError } = await supabase.rpc("platform_admin_touch_mfa");
  if (touchError) {
    console.error("[setup-mfa] touch failed:", touchError);
    return {
      ok: false,
      error: friendlyErrorMessage(
        touchError,
        "We couldn't finish MFA setup. Please try again."
      ),
    };
  }

  return { ok: true, recoveryCodes: plaintext };
}
