"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type SetPasswordResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Used by the forced /set-password page after invite. Unlike
 * changePasswordAction, this does NOT require the current password —
 * the user may only have a temp password they can't remember exactly.
 *
 * After a successful update, clears must_change_password on the profile
 * so the dashboard guard stops redirecting them.
 */
export async function setOwnPasswordAction(
  _prev: SetPasswordResult | null,
  formData: FormData
): Promise<SetPasswordResult> {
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

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "You must be signed in" };
  }

  const { error: pwError } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (pwError) {
    console.error("[setOwnPasswordAction] updateUser failed:", pwError);
    return {
      ok: false,
      error: friendlyErrorMessage(
        pwError,
        "We couldn't update your password. Please try again."
      ),
    };
  }

  const { error: flagError } = await supabase
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", user.id);
  if (flagError) {
    console.error("[setOwnPasswordAction] profile flag update failed:", flagError);
    return {
      ok: false,
      error: friendlyErrorMessage(
        flagError,
        "Your password was updated, but we couldn't refresh your account. Please sign in again."
      ),
    };
  }

  revalidatePath("/", "layout");
  redirect("/overview");
}
