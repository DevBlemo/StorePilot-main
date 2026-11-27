"use server";

import { revalidatePath } from "next/cache";
import { withAdminWrite } from "@/lib/admin/with-admin-write";
import { createServiceRoleClient } from "@/lib/admin/service-client";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Profile } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

export interface AdminStaffInput {
  first_name?: string;
  last_name?: string;
  phone?: string | null;
  branch_id?: string | null;
}

export async function adminUpdateStaffAction(
  userId: string,
  orgId: string,
  subscriptionId: string,
  input: AdminStaffInput,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_update_staff", {
        p_user_id: userId,
        p_input: sanitiseInput(input),
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Profile };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/staff`));
  }
  return result;
}

export async function adminChangeStaffRoleAction(
  userId: string,
  orgId: string,
  subscriptionId: string,
  newRole: string,
  reason: string
) {
  const trimmed = reason?.trim() ?? "";
  if (trimmed.length < 5) {
    return {
      ok: false as const,
      error: "Reason must be at least 5 characters (the tenant sees this).",
    };
  }

  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_change_staff_role", {
        p_user_id: userId,
        p_new_role: newRole,
        p_reason: trimmed,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Profile };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/staff`));
  }
  return result;
}

export async function adminSuspendStaffAction(
  userId: string,
  orgId: string,
  subscriptionId: string,
  reason: string
) {
  const trimmed = reason?.trim() ?? "";
  if (trimmed.length < 5) {
    return {
      ok: false as const,
      error: "Reason must be at least 5 characters (the tenant sees this).",
    };
  }

  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_suspend_staff", {
        p_user_id: userId,
        p_reason: trimmed,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Profile };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/staff`));
  }
  return result;
}

export async function adminReactivateStaffAction(
  userId: string,
  orgId: string,
  subscriptionId: string,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_reactivate_staff", {
        p_user_id: userId,
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Profile };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/staff`));
  }
  return result;
}

/**
 * Send a password-reset email to a staff user. Uses the service-role
 * client because the admin isn't authenticated AS the target user;
 * supabase.auth.admin.generateLink with type=recovery is the supported
 * privileged path.
 *
 * Audit is recorded explicitly here — there's no DB RPC wrapper, so
 * record_platform_audit must be called from the action.
 */
export async function adminSendStaffPasswordResetAction(
  userId: string,
  email: string,
  orgId: string,
  subscriptionId: string,
  reason: string
) {
  const trimmed = reason?.trim() ?? "";
  if (trimmed.length < 5) {
    return {
      ok: false as const,
      error: "Reason must be at least 5 characters (the tenant sees this).",
    };
  }

  return withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase, adminUserId }) => {
      const service = createServiceRoleClient();

      // generateLink with type=recovery sends/returns a one-time link the
      // user uses to set a new password. Configure redirectTo in Supabase
      // dashboard if you want the recovery flow to land on your /set-password.
      const { error } = await service.auth.admin.generateLink({
        type: "recovery",
        email,
      });
      if (error) {
        return { ok: false as const, error: friendlyErrorMessage(error) };
      }

      const { error: auditErr } = await supabase.rpc(
        "record_platform_audit",
        {
          p_entity_type: "staff",
          p_entity_id: userId,
          p_action: "password_reset",
          p_org_id: orgId,
          p_branch_id: null,
          p_before: null,
          p_after: null,
          p_reason: trimmed,
          p_metadata: { sent_to: email, by_admin: adminUserId },
        }
      );
      if (auditErr) {
        // The reset email already went out. Surface the audit failure to
        // the caller but don't roll back — audit best-effort.
        return {
          ok: true as const,
          data: undefined,
          message: `Reset email sent, but the audit log couldn't be updated: ${friendlyErrorMessage(auditErr)}`,
        };
      }

      revalidatePath(adminPath(`/subscriptions/${subscriptionId}/staff`));
      return { ok: true as const, data: undefined };
    }
  );
}

function sanitiseInput(input: AdminStaffInput): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  const setString = (key: keyof AdminStaffInput) => {
    const v = input[key];
    if (v === undefined) return;
    if (v === null) {
      out[key] = null;
      return;
    }
    out[key] = typeof v === "string" ? v.trim() : v;
  };

  setString("first_name");
  setString("last_name");
  setString("phone");
  setString("branch_id");

  return out;
}
