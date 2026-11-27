"use server";

import { revalidatePath } from "next/cache";
import { withAdminWrite } from "@/lib/admin/with-admin-write";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Product } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

export interface AdminProductInput {
  name?: string;
  description?: string | null;
  category_id?: string | null;
  base_price?: number;
  cost_price?: number;
  tax_rate?: number;
  unit?: string;
  track_inventory?: boolean;
  track_expiry?: boolean;
}

export async function adminCreateProductAction(
  orgId: string,
  branchId: string,
  subscriptionId: string,
  input: AdminProductInput,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_create_product", {
        p_org_id: orgId,
        p_branch_id: branchId,
        p_input: sanitiseInput(input, { requireName: true }),
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Product };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/products`));
  }
  return result;
}

export async function adminUpdateProductAction(
  productId: string,
  orgId: string,
  subscriptionId: string,
  input: AdminProductInput,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_update_product", {
        p_product_id: productId,
        p_input: sanitiseInput(input, { requireName: false }),
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Product };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/products`));
  }
  return result;
}

export async function adminArchiveProductAction(
  productId: string,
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
      const { data, error } = await supabase.rpc("admin_archive_product", {
        p_product_id: productId,
        p_reason: trimmed,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Product };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/products`));
  }
  return result;
}

export async function adminRestoreProductAction(
  productId: string,
  orgId: string,
  subscriptionId: string,
  reason?: string
) {
  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_restore_product", {
        p_product_id: productId,
        p_reason: reason?.trim() || null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Product };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/products`));
  }
  return result;
}

function sanitiseInput(
  input: AdminProductInput,
  { requireName }: { requireName: boolean }
): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  const setString = (key: keyof AdminProductInput) => {
    const v = input[key];
    if (v === undefined) return;
    if (v === null) {
      out[key] = null;
      return;
    }
    out[key] = typeof v === "string" ? v.trim() : v;
  };

  setString("name");
  setString("description");
  setString("category_id");
  setString("unit");

  if (input.base_price !== undefined) out.base_price = input.base_price;
  if (input.cost_price !== undefined) out.cost_price = input.cost_price;
  if (input.tax_rate !== undefined) out.tax_rate = input.tax_rate;
  if (input.track_inventory !== undefined) {
    out.track_inventory = input.track_inventory;
  }
  if (input.track_expiry !== undefined) {
    out.track_expiry = input.track_expiry;
  }

  if (requireName && out.name === undefined) {
    out.name = "";
  }

  return out;
}
