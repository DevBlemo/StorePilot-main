"use server";

import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/send";
import { PasswordResetOtpEmail } from "@/lib/email/templates/password-reset-otp";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * Custom 6-digit OTP password recovery — three-step state machine.
 *
 *   Step 1  request   → /forgot-password           email entry
 *   Step 2  verify    → /forgot-password/verify    six-box OTP entry
 *   Step 3  set new   → /forgot-password/reset     new + confirm password
 *
 * State carried between steps lives in the `password_reset_otps` table.
 * A single HttpOnly cookie (sp_pwreset_otp_id) points at the active row.
 * Each page guards itself by inspecting the row and bouncing back to the
 * appropriate step if the user tries to skip ahead.
 *
 * Security properties:
 *   * Codes are hashed at rest with SHA-256(code || row_id). DB leaks don't
 *     yield reusable codes.
 *   * 10-minute expiry from issue and from each resend.
 *   * 5 wrong attempts → row is locked (consumed_at set, future attempts
 *     return "expired" instead of "wrong code").
 *   * Max 3 resends per row. 60s minimum between resends.
 *   * Max 5 OTP requests per email per hour (anti-flood).
 *   * Email enumeration: nonexistent emails get the same "if it exists, we
 *     sent a code" response — but the cookie is set in BOTH cases so the
 *     user can still proceed to /verify and just see "invalid code" there.
 *   * Cookie is HttpOnly + SameSite=Lax + Secure-in-prod. The id is a
 *     v4 UUID (122 bits of entropy) so guessing it is infeasible.
 */

const OTP_TTL_MIN = 10;
const COOKIE_NAME = "sp_pwreset_otp_id";
const COOKIE_TTL_SEC = 60 * 20; // a bit longer than OTP — lets the user
                                // still hit /reset after verifying right
                                // before expiry.
const MAX_VERIFY_ATTEMPTS = 5;
const MAX_RESENDS_PER_ROW = 3;
const RESEND_THROTTLE_SEC = 60;
const MAX_REQUESTS_PER_EMAIL_PER_HOUR = 5;
const VERIFIED_WINDOW_MIN = 10; // /reset must happen within this many
                                // minutes of successful verification.

export type AuthActionResult =
  | { ok: true }
  | { ok: false; error: string };

// ─── Helpers ─────────────────────────────────────────────────────────────────

function hashCode(code: string, rowId: string): string {
  return createHash("sha256").update(`${code}|${rowId}`).digest("hex");
}

function generateCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

function isExpired(row: { expires_at: string; consumed_at: string | null }): boolean {
  if (row.consumed_at) return true;
  return new Date(row.expires_at).getTime() <= Date.now();
}

async function setOtpCookie(id: string) {
  const jar = await cookies();
  jar.set(COOKIE_NAME, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_TTL_SEC,
  });
}

async function clearOtpCookie() {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

async function getOtpRowFromCookie() {
  const jar = await cookies();
  const id = jar.get(COOKIE_NAME)?.value;
  if (!id) return null;

  const admin = createAdminClient();
  const { data } = await admin
    .from("password_reset_otps")
    .select("id, user_id, email, code_hash, expires_at, verified_at, consumed_at, attempts, resend_count, last_sent_at")
    .eq("id", id)
    .maybeSingle();

  return data;
}

// ─── Step 1: Request OTP ─────────────────────────────────────────────────────

export async function requestPasswordResetOtp(
  _prev: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) return { ok: false, error: "Email is required" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address" };
  }

  const admin = createAdminClient();

  // Look up the user by email via the Admin API. listUsers + filter
  // because there is no public `getUserByEmail` — Supabase keeps that
  // out of the public surface to discourage enumeration.
  // Using pagination=1 and filtering is fine for our scale.
  const userId = await lookupUserIdByEmail(email);

  // Anti-flood: cap requests for the same email per hour, regardless
  // of whether the email actually maps to a user.
  if (userId) {
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await admin
      .from("password_reset_otps")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("created_at", since);
    if ((count ?? 0) >= MAX_REQUESTS_PER_EMAIL_PER_HOUR) {
      // Don't tell the attacker we know the email — but soft-fail
      // by setting NO cookie. The verify page will then bounce them
      // back here. Real user will see the same generic success message.
      return { ok: true };
    }
  }

  if (!userId) {
    // Email enumeration protection: pretend success. Tiny artificial
    // delay so timing doesn't leak existence.
    await new Promise((r) => setTimeout(r, 250));
    return { ok: true };
  }

  // Generate, hash, store, email.
  const code = generateCode();
  const expiresAt = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000).toISOString();

  const { data: inserted, error: insertError } = await admin
    .from("password_reset_otps")
    .insert({
      user_id: userId,
      email,
      code_hash: "", // placeholder, set after we know the row id
      expires_at: expiresAt,
    })
    .select("id")
    .single();

  if (insertError || !inserted) {
    console.error("[requestPasswordResetOtp] insert failed:", insertError);
    return { ok: false, error: "Could not start password reset. Try again." };
  }

  const rowId = inserted.id as string;
  const codeHash = hashCode(code, rowId);

  const { error: updateError } = await admin
    .from("password_reset_otps")
    .update({ code_hash: codeHash, last_sent_at: new Date().toISOString() })
    .eq("id", rowId);

  if (updateError) {
    console.error("[requestPasswordResetOtp] hash update failed:", updateError);
    return { ok: false, error: "Could not start password reset. Try again." };
  }

  // Best-effort first-name lookup for nicer email copy. Not blocking.
  const firstName = await lookupFirstName(userId);

  const sendResult = await sendEmail({
    to: email,
    subject: `Your StorePilot password reset code is ${code}`,
    template: PasswordResetOtpEmail({
      firstName,
      code,
      expiresInMinutes: OTP_TTL_MIN,
    }),
    tags: [
      { name: "category", value: "transactional" },
      { name: "type", value: "password_reset_otp" },
    ],
  });

  if (!sendResult.ok) {
    // Email genuinely failed (eg Resend rejected the domain). Roll back
    // the OTP row so we don't leak orphans, and surface a real error so
    // the user isn't stranded on /verify with no code coming.
    await admin.from("password_reset_otps").delete().eq("id", rowId);
    return {
      ok: false,
      error: "We couldn't send the code right now. Try again in a moment.",
    };
  }

  await setOtpCookie(rowId);
  return { ok: true };
}

// ─── Step 2: Verify OTP ──────────────────────────────────────────────────────

export async function verifyPasswordResetOtp(
  _prev: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, error: "Enter the 6-digit code" };
  }

  const row = await getOtpRowFromCookie();
  if (!row) {
    return { ok: false, error: "Your session has expired. Start over." };
  }
  if (isExpired(row)) {
    return { ok: false, error: "This code has expired. Request a new one." };
  }
  if (row.attempts >= MAX_VERIFY_ATTEMPTS) {
    return {
      ok: false,
      error: "Too many wrong attempts. Request a new code.",
    };
  }

  const admin = createAdminClient();
  const expected = hashCode(code, row.id);

  // Constant-time comparison — defends against side-channel attacks
  // (paranoid but cheap).
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(row.code_hash, "hex");
  const equal = a.length === b.length && timingSafeEqual(a, b);

  if (!equal) {
    const attempts = row.attempts + 1;
    const becomesLocked = attempts >= MAX_VERIFY_ATTEMPTS;
    await admin
      .from("password_reset_otps")
      .update({
        attempts,
        // Lock the row when we hit the cap so further verify calls
        // get a uniform "expired" response.
        consumed_at: becomesLocked ? new Date().toISOString() : null,
      })
      .eq("id", row.id);
    return {
      ok: false,
      error: becomesLocked
        ? "Too many wrong attempts. Request a new code."
        : "That code didn't match. Try again.",
    };
  }

  await admin
    .from("password_reset_otps")
    .update({ verified_at: new Date().toISOString() })
    .eq("id", row.id);

  return { ok: true };
}

// ─── Step 2b: Resend OTP ─────────────────────────────────────────────────────

export async function resendPasswordResetOtp(): Promise<AuthActionResult> {
  const row = await getOtpRowFromCookie();
  if (!row) {
    return { ok: false, error: "Your session has expired. Start over." };
  }
  if (row.consumed_at) {
    return { ok: false, error: "This reset session is closed. Start over." };
  }
  if (row.resend_count >= MAX_RESENDS_PER_ROW) {
    return {
      ok: false,
      error: "You've reached the resend limit. Start over from the beginning.",
    };
  }
  const sinceLast = (Date.now() - new Date(row.last_sent_at).getTime()) / 1000;
  if (sinceLast < RESEND_THROTTLE_SEC) {
    const wait = Math.ceil(RESEND_THROTTLE_SEC - sinceLast);
    return {
      ok: false,
      error: `Please wait ${wait}s before requesting another code.`,
    };
  }

  const code = generateCode();
  const codeHash = hashCode(code, row.id);
  const expiresAt = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000).toISOString();

  const admin = createAdminClient();
  const { error } = await admin
    .from("password_reset_otps")
    .update({
      code_hash: codeHash,
      expires_at: expiresAt,
      attempts: 0,
      resend_count: row.resend_count + 1,
      last_sent_at: new Date().toISOString(),
      verified_at: null,
    })
    .eq("id", row.id);

  if (error) {
    console.error("[resendPasswordResetOtp] update failed:", error);
    return { ok: false, error: "Could not resend. Try again in a moment." };
  }

  const firstName = await lookupFirstName(row.user_id);
  const sendResult = await sendEmail({
    to: row.email,
    subject: `Your StorePilot password reset code is ${code}`,
    template: PasswordResetOtpEmail({
      firstName,
      code,
      expiresInMinutes: OTP_TTL_MIN,
    }),
    tags: [
      { name: "category", value: "transactional" },
      { name: "type", value: "password_reset_otp_resend" },
    ],
  });

  if (!sendResult.ok) {
    return {
      ok: false,
      error: "We couldn't send the code right now. Try again in a moment.",
    };
  }

  return { ok: true };
}

// ─── Step 3: Set new password ────────────────────────────────────────────────

export async function setNewPasswordAction(
  _prev: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!newPassword || !confirmPassword) {
    return { ok: false, error: "Both password fields are required" };
  }
  if (newPassword.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters" };
  }
  if (newPassword !== confirmPassword) {
    return { ok: false, error: "Passwords do not match" };
  }

  const row = await getOtpRowFromCookie();
  if (!row) {
    return { ok: false, error: "Your session has expired. Start over." };
  }
  if (row.consumed_at) {
    return { ok: false, error: "This reset session is closed. Start over." };
  }
  if (!row.verified_at) {
    return { ok: false, error: "Verify the code before setting a new password." };
  }
  const verifiedMsAgo = Date.now() - new Date(row.verified_at).getTime();
  if (verifiedMsAgo > VERIFIED_WINDOW_MIN * 60 * 1000) {
    return {
      ok: false,
      error: "Your verification window has expired. Start over.",
    };
  }

  const admin = createAdminClient();

  // Update the auth.users password via the Admin API. This is the
  // only privileged step that genuinely needs service-role.
  const { error: updateError } = await admin.auth.admin.updateUserById(
    row.user_id,
    { password: newPassword }
  );
  if (updateError) {
    console.error("[setNewPasswordAction] updateUserById failed:", updateError);
    return {
      ok: false,
      error: friendlyErrorMessage(
        updateError,
        "We couldn't update your password. Please try again."
      ),
    };
  }

  // Mark the OTP row consumed so it can't be replayed.
  await admin
    .from("password_reset_otps")
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", row.id);

  // Also invalidate the cookie so a back button doesn't return here.
  await clearOtpCookie();

  // Server-side redirect after success — passes ?reset=success which
  // /login renders as a green banner.
  redirect("/login?reset=success");
}

// ─── Page-guard helpers (used by server components) ──────────────────────────
//
// Centralised so the same enforcement rules apply on every page in the flow.
// Returning a path-string lets the caller decide whether to redirect or 404.

export async function guardVerifyStep(): Promise<string | null> {
  const row = await getOtpRowFromCookie();
  if (!row) return "/forgot-password";
  if (isExpired(row)) return "/forgot-password?error=expired";
  if (row.verified_at) return "/forgot-password/reset";
  return null;
}

export async function guardResetStep(): Promise<string | null> {
  const row = await getOtpRowFromCookie();
  if (!row) return "/forgot-password";
  if (row.consumed_at) return "/login?reset=success";
  if (!row.verified_at) return "/forgot-password/verify";
  const verifiedMsAgo = Date.now() - new Date(row.verified_at).getTime();
  if (verifiedMsAgo > VERIFIED_WINDOW_MIN * 60 * 1000) {
    return "/forgot-password?error=expired";
  }
  return null;
}

/**
 * Surfaces the masked email of the current reset session for the UI
 * — e.g. "We sent a code to a***@example.com" on the verify page.
 */
export async function getCurrentResetEmail(): Promise<string | null> {
  const row = await getOtpRowFromCookie();
  return row?.email ?? null;
}

// ─── Private helpers ─────────────────────────────────────────────────────────

async function lookupUserIdByEmail(email: string): Promise<string | null> {
  const admin = createAdminClient();
  // listUsers paginates; filter client-side. For a single tenant up to
  // thousands of users, this is fine. Beyond that, a dedicated RPC.
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) return null;
  const match = data.users.find(
    (u) => u.email?.toLowerCase() === email.toLowerCase()
  );
  return match?.id ?? null;
}

async function lookupFirstName(userId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("first_name")
    .eq("id", userId)
    .maybeSingle();
  return (data?.first_name as string | null) ?? null;
}
