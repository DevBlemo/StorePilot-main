"use server";

import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/send";
import { SignupOtpEmail } from "@/lib/email/templates/signup-otp";
import { WelcomeEmail } from "@/lib/email/templates/welcome";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { IndustryType } from "@/types/database";

/**
 * Custom 6-digit OTP signup verification — three-step state machine.
 *
 *   Step 1  request   → /register             form submit
 *   Step 2  verify    → /verify-otp           six-box OTP entry
 *   ↓ auto-redirect on success → /overview (or /checkout/<plan>)
 *
 * State carried between steps lives in the `signup_email_otps` table. A
 * single HttpOnly cookie (sp_signup_otp_id) points at the active row. The
 * verify page server-side guards itself by inspecting the row and bouncing
 * back to /register if the user tries to skip ahead.
 *
 * Security properties (mirror password reset):
 *   * Codes are hashed at rest with SHA-256(code || row_id). DB leaks don't
 *     yield reusable codes.
 *   * 10-minute expiry from issue and from each resend.
 *   * 5 wrong attempts → row is locked (consumed_at set, future attempts
 *     return "expired" instead of "wrong code").
 *   * Max 3 resends per row. 60s minimum between resends.
 *   * Max 5 OTP requests per email per hour (anti-flood).
 *   * No password storage on our side — the auth.users row is created
 *     upfront via Admin API with email_confirm:false, and on verify we
 *     flip email_confirmed_at and issue a session via generateLink. The
 *     plaintext password lives only in the user's browser memory between
 *     /register submit and signUp completion.
 *   * Cookie is HttpOnly + SameSite=Lax + Secure-in-prod. The id is a
 *     v4 UUID (122 bits of entropy) so guessing it is infeasible.
 */

const OTP_TTL_MIN = 10;
const COOKIE_NAME = "sp_signup_otp_id";
const COOKIE_TTL_SEC = 60 * 20;
const MAX_VERIFY_ATTEMPTS = 5;
const MAX_RESENDS_PER_ROW = 3;
const RESEND_THROTTLE_SEC = 60;
const MAX_REQUESTS_PER_EMAIL_PER_HOUR = 5;

const VALID_INDUSTRIES: IndustryType[] = [
  "retail",
  "supermarket",
  "pharmacy",
  "restaurant",
  "wholesale",
  "custom",
];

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
    .from("signup_email_otps")
    .select("id, user_id, email, business_name, industry, first_name, last_name, selected_plan, billing_cycle, code_hash, expires_at, verified_at, consumed_at, attempts, resend_count, last_sent_at")
    .eq("id", id)
    .maybeSingle();

  return data;
}

async function getRequestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host");
  if (!host) return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const proto =
    h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

async function lookupExistingUserByEmail(email: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) return null;
  return (
    data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase()) ??
    null
  );
}

// ─── Step 1: Request OTP ─────────────────────────────────────────────────────

export async function requestSignupOtp(
  _prev: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  const businessName = String(formData.get("businessName") ?? "").trim();
  const industry = String(formData.get("industry") ?? "").trim() as IndustryType;
  const firstName = String(formData.get("firstName") ?? "").trim();
  const lastName = String(formData.get("lastName") ?? "").trim();
  const planCode = String(formData.get("planCode") ?? "").trim() || null;
  const billingCycleRaw = String(formData.get("billingCycle") ?? "").trim();
  const billingCycle =
    billingCycleRaw === "yearly"
      ? "yearly"
      : billingCycleRaw === "monthly"
        ? "monthly"
        : null;

  // Validation — mirrors the prior signUpAction so the UX surface is the same.
  if (!email || !password || !businessName || !firstName || !lastName) {
    return { ok: false, error: "All fields are required" };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address" };
  }
  if (password.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters" };
  }
  if (password !== confirmPassword) {
    return { ok: false, error: "Passwords do not match" };
  }
  if (!VALID_INDUSTRIES.includes(industry)) {
    return { ok: false, error: "Please select a valid industry" };
  }

  const admin = createAdminClient();

  // Anti-flood: cap requests for the same email per hour.
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentCount } = await admin
    .from("signup_email_otps")
    .select("id", { count: "exact", head: true })
    .eq("email", email)
    .gte("created_at", since);
  if ((recentCount ?? 0) >= MAX_REQUESTS_PER_EMAIL_PER_HOUR) {
    return {
      ok: false,
      error: "Too many signup attempts for this email. Wait an hour and try again.",
    };
  }

  // Find or create the auth.users row. Three cases:
  //   (a) No user with this email → create unconfirmed.
  //   (b) Existing unconfirmed user → reuse (the previous attempt didn't
  //       complete; we'll just issue a new OTP against the same row).
  //   (c) Existing CONFIRMED user → this email is already signed up.
  const existing = await lookupExistingUserByEmail(email);
  let userId: string;

  if (existing) {
    if (existing.email_confirmed_at) {
      return {
        ok: false,
        error:
          "An account with this email already exists. Try signing in, or reset your password.",
      };
    }
    // Unconfirmed — update password + metadata so the user can change them
    // if they got the previous attempt wrong, and reuse the row.
    userId = existing.id;
    const { error: updateErr } = await admin.auth.admin.updateUserById(userId, {
      password,
      user_metadata: {
        business_name: businessName,
        industry,
        first_name: firstName,
        last_name: lastName,
        selected_plan: planCode,
        billing_cycle: billingCycle,
      },
    });
    if (updateErr) {
      console.error("[requestSignupOtp] updateUserById failed:", updateErr);
      return { ok: false, error: "Could not start signup. Try again." };
    }
  } else {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: false,
      user_metadata: {
        business_name: businessName,
        industry,
        first_name: firstName,
        last_name: lastName,
        selected_plan: planCode,
        billing_cycle: billingCycle,
      },
    });
    if (createErr || !created?.user) {
      console.error("[requestSignupOtp] createUser failed:", createErr);
      return { ok: false, error: "Could not start signup. Try again." };
    }
    userId = created.user.id;
  }

  // Insert the OTP row, capture the id, then write the hash (which is
  // derived from the id so we can never confuse codes across rows).
  const expiresAt = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000).toISOString();
  const { data: inserted, error: insertError } = await admin
    .from("signup_email_otps")
    .insert({
      user_id: userId,
      email,
      business_name: businessName,
      industry,
      first_name: firstName,
      last_name: lastName,
      selected_plan: planCode,
      billing_cycle: billingCycle,
      code_hash: "",
      expires_at: expiresAt,
    })
    .select("id")
    .single();

  if (insertError || !inserted) {
    console.error("[requestSignupOtp] OTP insert failed:", insertError);
    return { ok: false, error: "Could not start signup. Try again." };
  }

  const rowId = inserted.id as string;
  const code = generateCode();
  const codeHash = hashCode(code, rowId);

  const { error: hashErr } = await admin
    .from("signup_email_otps")
    .update({ code_hash: codeHash, last_sent_at: new Date().toISOString() })
    .eq("id", rowId);
  if (hashErr) {
    console.error("[requestSignupOtp] hash update failed:", hashErr);
    return { ok: false, error: "Could not start signup. Try again." };
  }

  const sendResult = await sendEmail({
    to: email,
    subject: `Your StorePilot verification code is ${code}`,
    template: SignupOtpEmail({
      firstName,
      businessName,
      code,
      expiresInMinutes: OTP_TTL_MIN,
    }),
    tags: [
      { name: "category", value: "transactional" },
      { name: "type", value: "signup_otp" },
    ],
  });

  if (!sendResult.ok) {
    // Roll back the OTP row so we don't strand the user mid-flow. The
    // auth.users row stays — if they retry, we'll reuse it via the
    // unconfirmed-user path above.
    await admin.from("signup_email_otps").delete().eq("id", rowId);
    return {
      ok: false,
      error: "We couldn't send the code right now. Try again in a moment.",
    };
  }

  await setOtpCookie(rowId);
  return { ok: true };
}

// ─── Step 2: Verify OTP ──────────────────────────────────────────────────────

export async function verifySignupOtp(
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
    return { ok: false, error: "Too many wrong attempts. Request a new code." };
  }

  const admin = createAdminClient();
  const expected = hashCode(code, row.id);

  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(row.code_hash, "hex");
  const equal = a.length === b.length && timingSafeEqual(a, b);

  if (!equal) {
    const attempts = row.attempts + 1;
    const becomesLocked = attempts >= MAX_VERIFY_ATTEMPTS;
    await admin
      .from("signup_email_otps")
      .update({
        attempts,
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

  // Mark the OTP row verified up front. From this point we treat any
  // downstream failure as recoverable (the user is signed up; provisioning
  // can be retried) rather than something that should let them re-use this
  // OTP.
  await admin
    .from("signup_email_otps")
    .update({ verified_at: new Date().toISOString() })
    .eq("id", row.id);

  // ── Confirm the auth.users row ──
  // Once email_confirmed_at is non-null, the user can sign in normally and
  // their access tokens carry the standard claims.
  const { error: confirmErr } = await admin.auth.admin.updateUserById(
    row.user_id,
    { email_confirm: true }
  );
  if (confirmErr) {
    console.error("[verifySignupOtp] email_confirm failed:", confirmErr);
    return {
      ok: false,
      error: "We verified your code but couldn't activate the account. Try again.",
    };
  }

  // ── Issue a session ──
  // generateLink returns a hashed_token we can immediately exchange for a
  // real session via verifyOtp — no password needed on this server. The
  // ssr client picks up the session cookies because we call verifyOtp on
  // the request-scoped client, not the admin client.
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: row.email,
  });
  if (linkErr || !linkData.properties?.hashed_token) {
    console.error("[verifySignupOtp] generateLink failed:", linkErr);
    return {
      ok: false,
      error: "Account confirmed but session creation failed. Sign in to continue.",
    };
  }

  const supabase = await createClient();
  const { error: sessionErr } = await supabase.auth.verifyOtp({
    type: "magiclink",
    token_hash: linkData.properties.hashed_token,
  });
  if (sessionErr) {
    console.error("[verifySignupOtp] verifyOtp(magiclink) failed:", sessionErr);
    return {
      ok: false,
      error: "Account confirmed but session creation failed. Sign in to continue.",
    };
  }

  // ── Provision the tenant ──
  const { error: rpcError } = await supabase.rpc("complete_signup", {
    p_business_name: row.business_name,
    p_industry: row.industry,
    p_first_name: row.first_name,
    p_last_name: row.last_name,
  });
  if (rpcError && !rpcError.message.includes("already completed")) {
    console.error("[verifySignupOtp] complete_signup failed:", rpcError);
    return {
      ok: false,
      error: friendlyErrorMessage(
        rpcError,
        "Your email is verified, but we couldn't finish setting up your business. Please try again or contact support."
      ),
    };
  }

  // Refresh so the new JWT picks up tenant_id via the custom_access_token_hook.
  const { error: refreshError } = await supabase.auth.refreshSession();
  if (refreshError) {
    console.error("[verifySignupOtp] refreshSession failed:", refreshError);
    return {
      ok: false,
      error: "Setup complete, but session refresh failed. Please sign in.",
    };
  }

  // Welcome email — non-blocking. Failure here must NOT undo signup.
  const origin = await getRequestOrigin();
  await sendEmail({
    to: row.email,
    subject: `Welcome to StorePilot, ${row.first_name} 👋`,
    template: WelcomeEmail({
      firstName: row.first_name,
      businessName: row.business_name,
      ctaUrl: `${origin}/overview`,
    }),
    tags: [
      { name: "category", value: "transactional" },
      { name: "type", value: "welcome" },
    ],
  });

  // ── Consume + cleanup ──
  await admin
    .from("signup_email_otps")
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", row.id);
  await clearOtpCookie();

  revalidatePath("/", "layout");
  redirect(postSignupDestination(row.selected_plan, row.billing_cycle));
}

// ─── Step 2b: Resend OTP ─────────────────────────────────────────────────────

export async function resendSignupOtp(): Promise<AuthActionResult> {
  const row = await getOtpRowFromCookie();
  if (!row) {
    return { ok: false, error: "Your session has expired. Start over." };
  }
  if (row.consumed_at) {
    return { ok: false, error: "This signup session is closed. Start over." };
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
    .from("signup_email_otps")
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
    console.error("[resendSignupOtp] update failed:", error);
    return { ok: false, error: "Could not resend. Try again in a moment." };
  }

  const sendResult = await sendEmail({
    to: row.email,
    subject: `Your StorePilot verification code is ${code}`,
    template: SignupOtpEmail({
      firstName: row.first_name,
      businessName: row.business_name,
      code,
      expiresInMinutes: OTP_TTL_MIN,
    }),
    tags: [
      { name: "category", value: "transactional" },
      { name: "type", value: "signup_otp_resend" },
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

// ─── Page guard (for /verify-otp server component) ───────────────────────────

export async function guardSignupVerifyStep(): Promise<string | null> {
  const row = await getOtpRowFromCookie();
  if (!row) return "/register";
  if (isExpired(row)) return "/register?error=expired";
  return null;
}

export async function getCurrentSignupEmail(): Promise<string | null> {
  const row = await getOtpRowFromCookie();
  return row?.email ?? null;
}

// ─── Where to send the user once provisioning finishes ───────────────────────

function postSignupDestination(
  planCode: string | null,
  billingCycle: string | null
): string {
  if (!planCode) return "/overview";
  const cycle = billingCycle === "yearly" ? "yearly" : "monthly";
  const params = new URLSearchParams({ cycle });
  return `/checkout/${encodeURIComponent(planCode)}?${params.toString()}`;
}
