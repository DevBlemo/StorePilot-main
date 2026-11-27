"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * Auth Server Actions — Sign-in and Sign-out only.
 *
 * Sign-in:  signInAction        → email/password → redirects to /overview
 * Sign-out: signOutAction       → clears till state + supabase session
 *
 * Sign-up (custom 6-digit OTP) lives in src/lib/auth/signup-otp.ts.
 * Forgot-password (custom 6-digit OTP) lives in src/lib/auth/password-reset.ts.
 */

export type AuthActionResult =
  | { ok: true }
  | { ok: false; error: string };

// ─── Sign In ─────────────────────────────────────────────────────────────────

export async function signInAction(
  _prev: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { ok: false, error: "Email and password are required" };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { ok: false, error: friendlyErrorMessage(error) };
  }

  // Force a session refresh so the JWT picks up the latest claims
  // from the custom_access_token_hook (tenant_id + role).
  // Without this, the first request after login may carry a stale JWT
  // that doesn't have tenant_id, causing RLS to block profile reads.
  await supabase.auth.refreshSession();

  revalidatePath("/", "layout");
  redirect("/overview");
}

// ─── Sign Out ────────────────────────────────────────────────────────────────

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  // Clear the till's active cashier first — best-effort. If this row sticks
  // around past sign-out, the next person to sign in as this user would
  // inherit a stale active cashier and see /overview behave like the till.
  await supabase.rpc("clear_active_cashier");
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
