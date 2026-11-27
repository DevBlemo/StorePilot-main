"use server";

import { revalidatePath } from "next/cache";
import { withAdminWrite } from "@/lib/admin/with-admin-write";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Order, PaymentMethod } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

export async function adminVoidOrderAction(
  orderId: string,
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
      const { data, error } = await supabase.rpc("admin_void_order", {
        p_order_id: orderId,
        p_reason: trimmed,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Order };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/orders`));
  }
  return result;
}

export async function adminRefundOrderAction(
  orderId: string,
  orgId: string,
  subscriptionId: string,
  reason: string,
  refundMethod?: PaymentMethod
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
      const { data, error } = await supabase.rpc("admin_refund_order", {
        p_order_id: orderId,
        p_reason: trimmed,
        p_refund_method: refundMethod ?? null,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as Order };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/orders`));
  }
  return result;
}

export async function adminAddOrderNoteAction(
  orderId: string,
  orgId: string,
  subscriptionId: string,
  note: string
) {
  const trimmed = note?.trim() ?? "";
  if (trimmed.length < 3) {
    return {
      ok: false as const,
      error: "Note must be at least 3 characters.",
    };
  }

  const result = await withAdminWrite(
    { orgId, tier: "support" },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("admin_add_order_note", {
        p_order_id: orderId,
        p_note: trimmed,
      });
      if (error) return { ok: false as const, error: friendlyErrorMessage(error) };
      return { ok: true as const, data: data as string };
    }
  );

  if (result.ok) {
    revalidatePath(adminPath(`/subscriptions/${subscriptionId}/orders`));
  }
  return result;
}
