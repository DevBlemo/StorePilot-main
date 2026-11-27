"use server";

import { revalidatePath } from "next/cache";
import { withAdminWrite } from "@/lib/admin/with-admin-write";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Customer } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

export interface AdminCustomerInput {
  name?: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  business_name?: string | null;
  tax_id?: string | null;
  credit_limit?: number;
  loyalty_tier?: string;
  notes?: string | null;
}

/**
 * `Customer | undefined` because Supabase returns `null` when an RPC has
 * RETURNS <table> and selects nothing — we want our discriminant on `ok`
 * not on data presence.
 */

export async function adminCreateCustomerAction(
  orgId: string,
  subscriptionId: string,
  input: AdminCustomerInput,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_create_customer", {
        p_org_id: orgId,
        p_input: sanitiseInput(input, { requireName: true }),
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Customer };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/customers`));
  }
  return result;
}

export async function adminUpdateCustomerAction(
  customerId: string,
  orgId: string,
  subscriptionId: string,
  input: AdminCustomerInput,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_update_customer", {
        p_customer_id: customerId,
        p_input: sanitiseInput(input, { requireName: false }),
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Customer };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/customers`));
  }
  return result;
}

export async function adminArchiveCustomerAction(
  customerId: string,
  orgId: string,
  subscriptionId: string,
  reason: string
) {
  const trimmedReason = reason?.trim() ?? "";
  if (trimmedReason.length < 5) {
    return {
      ok: false as const,
      error: "Reason must be at least 5 characters (the tenant sees this).",
    };
  }

  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_archive_customer", {
        p_customer_id: customerId,
        p_reason: trimmedReason,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Customer };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/customers`));
  }
  return result;
}

export async function adminRestoreCustomerAction(
  customerId: string,
  orgId: string,
  subscriptionId: string,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_restore_customer", {
        p_customer_id: customerId,
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Customer };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/customers`));
  }
  return result;
}

/**
 * Trim strings, collapse empty strings to null, and drop undefined keys
 * so we don't send `{ email: undefined }` and end up clearing fields on
 * partial updates. For create, `requireName` ensures the name key is
 * present even if blank (the RPC will reject).
 */
function sanitiseInput(
  input: AdminCustomerInput,
  { requireName }: { requireName: boolean }
): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  const setString = (key: keyof AdminCustomerInput) => {
    const v = input[key];
    if (v === undefined) return;
    if (v === null) {
      out[key] = null;
      return;
    }
    out[key] = typeof v === "string" ? v.trim() : v;
  };

  setString("name");
  setString("email");
  setString("phone");
  setString("address");
  setString("business_name");
  setString("tax_id");
  setString("loyalty_tier");
  setString("notes");

  if (input.credit_limit !== undefined) {
    out.credit_limit = input.credit_limit;
  }

  if (requireName && out.name === undefined) {
    out.name = "";
  }

  return out;
}
