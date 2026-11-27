"use server";

import { revalidatePath } from "next/cache";
import { requireAdminMFA, roleAtLeast } from "@/lib/admin/guard";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { adminPath } from "@/lib/admin/paths";

/**
 * Triage actions for the contact inbox.
 *
 * Deliberately not wrapped in `withAdminWrite`: that helper requires an
 * active support session for a target org, and an enquiry from the marketing
 * site belongs to no organisation — the sender is usually not a customer yet.
 * The other two guards it composes (admin identity, fresh MFA) still apply
 * here; only the org-scoped one is inapplicable.
 *
 * The transition itself, its timestamps and its audit row are the database's
 * job. See admin_set_contact_status in 00075.
 */

export type ContactStatus = "new" | "read" | "responded" | "resolved" | "spam";

export type ContactActionResult =
  | { ok: true }
  | { ok: false; error: string };

export async function setContactStatusAction(input: {
  id: string;
  status: ContactStatus;
  notes?: string;
}): Promise<ContactActionResult> {
  // Redirects rather than returning on failure — auth, platform-admin
  // membership and MFA freshness are all handled inside.
  const { supabase, admin } = await requireAdminMFA();

  // Viewers may read the inbox but not move anything through it.
  if (!roleAtLeast(admin.role, "support")) {
    return { ok: false, error: "Your admin role can't change enquiry status." };
  }

  const { error } = await supabase.rpc("admin_set_contact_status", {
    p_id: input.id,
    p_status: input.status,
    p_notes: input.notes ?? null,
  });

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/messages"));
  revalidatePath(adminPath(), "layout");
  return { ok: true };
}
