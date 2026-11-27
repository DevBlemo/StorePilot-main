"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * Profile Server Actions
 * ─────────────────────────────────────────────────────────────────────────────
 * All profile updates go through RLS — a user can only update their own row.
 *
 * Password/email changes go through Supabase Auth (auth.users table), which
 * also syncs the email column in public.profiles via the on_auth_user trigger
 * when the email is confirmed.
 */

export type ProfileActionResult =
  | { ok: true; message?: string }
  | { ok: false; error: string };

// ─── Update Profile (name, phone) ────────────────────────────────────────────

export async function updateProfileAction(
  _prev: ProfileActionResult | null,
  formData: FormData
): Promise<ProfileActionResult> {
  const firstName = String(formData.get("firstName") ?? "").trim();
  const lastName = String(formData.get("lastName") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();

  if (!firstName || !lastName) {
    return { ok: false, error: "First name and last name are required" };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "You must be signed in" };
  }

  const { error } = await supabase
    .from("profiles")
    .update({
      first_name: firstName,
      last_name: lastName,
      phone: phone || null,
    })
    .eq("id", user.id);

  if (error) {
    return { ok: false, error: friendlyErrorMessage(error) };
  }

  revalidatePath("/", "layout");
  return { ok: true, message: "Profile updated" };
}

// ─── Change Password ─────────────────────────────────────────────────────────

export async function changePasswordAction(
  _prev: ProfileActionResult | null,
  formData: FormData
): Promise<ProfileActionResult> {
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!currentPassword || !newPassword || !confirmPassword) {
    return { ok: false, error: "All password fields are required" };
  }
  if (newPassword.length < 8) {
    return { ok: false, error: "New password must be at least 8 characters" };
  }
  if (newPassword !== confirmPassword) {
    return { ok: false, error: "New passwords do not match" };
  }
  if (currentPassword === newPassword) {
    return {
      ok: false,
      error: "New password must be different from current password",
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return { ok: false, error: "You must be signed in" };
  }

  // Verify the current password by attempting a sign-in with it.
  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  });

  if (verifyError) {
    return { ok: false, error: "Current password is incorrect" };
  }

  // Update the password
  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updateError) {
    return { ok: false, error: friendlyErrorMessage(updateError) };
  }

  return { ok: true, message: "Password changed successfully" };
}

// ─── Change Email (triggers Supabase confirmation flow) ──────────────────────

export async function changeEmailAction(
  _prev: ProfileActionResult | null,
  formData: FormData
): Promise<ProfileActionResult> {
  const newEmail = String(formData.get("newEmail") ?? "")
    .trim()
    .toLowerCase();

  if (!newEmail) {
    return { ok: false, error: "New email is required" };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    return { ok: false, error: "Please enter a valid email address" };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "You must be signed in" };
  }
  if (user.email === newEmail) {
    return { ok: false, error: "That's already your current email" };
  }

  const { error } = await supabase.auth.updateUser({ email: newEmail });
  if (error) {
    return { ok: false, error: friendlyErrorMessage(error) };
  }

  return {
    ok: true,
    message: `Confirmation link sent to ${newEmail}. Your email will change once you confirm it.`,
  };
}

// ─── Update Avatar URL ───────────────────────────────────────────────────────

export async function updateAvatarAction(
  avatarUrl: string | null
): Promise<ProfileActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "You must be signed in" };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ avatar_url: avatarUrl })
    .eq("id", user.id);

  if (error) {
    return { ok: false, error: friendlyErrorMessage(error) };
  }

  revalidatePath("/", "layout");
  return { ok: true, message: avatarUrl ? "Avatar updated" : "Avatar removed" };
}
