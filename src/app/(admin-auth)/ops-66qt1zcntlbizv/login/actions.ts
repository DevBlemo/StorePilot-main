"use server";

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin/paths";

export type AdminLoginResult =
  | { ok: false; error: string }
  // No `ok: true` — success redirects via `redirect()` and never returns.
  | never;

/**
 * Admin sign-in.
 *
 * 1. Authenticate via email/password against Supabase.
 * 2. Confirm the user is a platform admin. If not, sign them out
 *    immediately — they should never end up in any kind of admin session.
 * 3. Route by MFA state:
 *    - No verified TOTP factor → /admin/setup-mfa
 *    - Has factor              → /admin/verify-mfa
 *
 * We deliberately give a generic "invalid email or password" message
 * for both "wrong creds" and "not an admin" failures — leaks no
 * information about who is or isn't a platform admin.
 */
export async function adminLoginAction(
  _prev: AdminLoginResult | null,
  formData: FormData
): Promise<AdminLoginResult> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { ok: false, error: "Email and password are required." };
  }

  const supabase = await createClient();

  const { data: authData, error: authError } =
    await supabase.auth.signInWithPassword({ email, password });

  if (authError || !authData?.user) {
    return { ok: false, error: "Invalid email or password." };
  }

  // Gate on platform_admins membership BEFORE leaving the user signed in.
  const { data: admin } = await supabase
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (!admin) {
    // Sign them out so a tenant user who fat-fingered the admin URL
    // doesn't end up with a stale session pointing at the admin host.
    await supabase.auth.signOut();
    return { ok: false, error: "Invalid email or password." };
  }

  // Branch on existing TOTP factor. `data.totp` from listFactors is
  // already filtered to verified factors only — any entry means MFA
  // is set up. No factor → enrolment first.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const hasVerifiedTotp = (factors?.totp ?? []).length > 0;

  redirect(hasVerifiedTotp ? adminPath("/verify-mfa") : adminPath("/setup-mfa"));
}

/**
 * Admin sign-out. Clears the Supabase session and returns to the admin
 * login screen (not the tenant /login — an admin's home is the admin host).
 */
export async function adminSignOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(adminPath("/login"));
}
