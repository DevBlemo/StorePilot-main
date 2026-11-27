"use server";

import { revalidatePath } from "next/cache";
import { withAdminWrite } from "@/lib/admin/with-admin-write";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Branch } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

export interface AdminBranchInput {
  name?: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  settings?: Record<string, unknown>;
}

export async function adminCreateBranchAction(
  orgId: string,
  subscriptionId: string,
  input: AdminBranchInput,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_create_branch", {
        p_org_id: orgId,
        p_input: sanitiseInput(input, { requireName: true }),
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Branch };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/branches`));
    // Branch billing editor on the detail page lists branches.
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}`));
  }
  return result;
}

export async function adminUpdateBranchAction(
  branchId: string,
  orgId: string,
  subscriptionId: string,
  input: AdminBranchInput,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_update_branch", {
        p_branch_id: branchId,
        p_input: sanitiseInput(input, { requireName: false }),
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Branch };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/branches`));
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}`));
  }
  return result;
}

export async function adminDeactivateBranchAction(
  branchId: string,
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
      const { data, error } = await supabase.rpc("admin_deactivate_branch", {
        p_branch_id: branchId,
        p_reason: trimmed,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Branch };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/branches`));
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}`));
  }
  return result;
}

export async function adminReactivateBranchAction(
  branchId: string,
  orgId: string,
  subscriptionId: string,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_reactivate_branch", {
        p_branch_id: branchId,
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Branch };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/branches`));
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}`));
  }
  return result;
}

function sanitiseInput(
  input: AdminBranchInput,
  { requireName }: { requireName: boolean }
): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  const setString = (key: keyof AdminBranchInput) => {
    const v = input[key];
    if (v === undefined) return;
    if (v === null) {
      out[key] = null;
      return;
    }
    out[key] = typeof v === "string" ? v.trim() : v;
  };

  setString("name");
  setString("address");
  setString("phone");
  setString("email");

  if (input.settings !== undefined) {
    out.settings = input.settings;
  }

  if (requireName && out.name === undefined) {
    out.name = "";
  }

  return out;
}
