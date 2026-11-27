"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { loadGuardedSession } from "@/lib/auth/guard";
import { ENTRY_MISTAKE, LOSS_REASONS } from "@/lib/inventory/stock-loss";

export type ReceiveGoodsInput = {
  po_id: string;
  items: {
    po_item_id: string;
    product_id: string;
    variant_id?: string | null;
    received_qty: number;
  }[];
};

export type ReceiveGoodsResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Receive goods against a Purchase Order:
 *   1. Update Purchase Order status to 'received'
 *   2. Update each Purchase Order item's received_qty
 *   3. Upsert inventory (increment stock)
 *   4. Log stock adjustments for audit trail
 */
export async function receiveGoods(
  input: ReceiveGoodsInput
): Promise<ReceiveGoodsResult> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id, branch_id")
    .eq("id", user.id)
    .single();
  if (!profile) return { ok: false, error: "Profile not found" };

  const orgId = profile.org_id;
  const branchId = profile.branch_id;
  if (!branchId) return { ok: false, error: "No branch assigned" };

  // 1. Update Purchase Order status
  const { error: poError } = await supabase
    .from("purchase_orders")
    .update({ status: "received", received_at: new Date().toISOString() })
    .eq("id", input.po_id);

  if (poError) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        poError,
        "Couldn't update the purchase order. Please try again."
      ),
    };
  }

  // 2. Process each item
  for (const item of input.items) {
    if (item.received_qty <= 0) continue;

    // Update Purchase Order item received_qty
    await supabase
      .from("purchase_order_items")
      .update({ received_qty: item.received_qty })
      .eq("id", item.po_item_id);

    // Upsert inventory
    const { data: existing } = await supabase
      .from("inventory")
      .select("id, quantity")
      .eq("branch_id", branchId)
      .eq("product_id", item.product_id)
      .is("variant_id", item.variant_id ?? null)
      .maybeSingle();

    if (existing) {
      await supabase
        .from("inventory")
        .update({ quantity: existing.quantity + item.received_qty })
        .eq("id", existing.id);
    } else {
      await supabase.from("inventory").insert({
        org_id: orgId,
        branch_id: branchId,
        product_id: item.product_id,
        variant_id: item.variant_id ?? null,
        quantity: item.received_qty,
      });
    }

    // Log stock adjustment
    await supabase.from("stock_adjustments").insert({
      org_id: orgId,
      branch_id: branchId,
      product_id: item.product_id,
      variant_id: item.variant_id ?? null,
      adjusted_by: user.id,
      quantity_change: item.received_qty,
      reason: "received",
      notes: `Purchase Order received - ${input.po_id.slice(0, 8)}`,
    });
  }

  return { ok: true };
}

/* ── Relabel a stock loss as an entry mistake ────────────────────────── */

const LOSS_LABELS: Record<string, string> = {
  damage: "damaged or expired",
  theft: "missing or stolen",
  count_correction: "counted less than recorded",
};

/**
 * A reduction recorded as damage, theft or a count correction that was
 * really someone fixing a typing mistake. Relabelled so the profit report
 * stops counting it as goods the shop lost; the stock figure is untouched.
 *
 * Owners, admins and managers only: it changes reported profit. The old
 * reason, who changed it and when are written into the notes, and the
 * activity trail records the change as well.
 */
export async function markAdjustmentAsEntryMistake(
  adjustmentId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await loadGuardedSession();
  if (!session.user) return { ok: false, error: "Not authenticated" };
  const role = (session.effectiveRole ?? "").toLowerCase();
  if (!["owner", "admin", "manager", "super_admin"].includes(role)) {
    return { ok: false, error: "Only an owner or manager can change this." };
  }

  const supabase = await createClient();
  const { data: adj, error } = await supabase
    .from("stock_adjustments")
    .select("id, reason, quantity_change, notes")
    .eq("id", adjustmentId)
    .maybeSingle();
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  if (!adj) return { ok: false, error: "That stock movement couldn't be found." };
  if (!(Number(adj.quantity_change) < 0) || !LOSS_REASONS.has(adj.reason)) {
    return { ok: false, error: "Only stock losses can be marked as an entry mistake." };
  }

  const { data: who } = await supabase
    .from("profiles")
    .select("first_name, last_name")
    .eq("id", session.effectiveUserId ?? session.user.id)
    .maybeSingle();
  const name = who ? `${who.first_name} ${who.last_name}`.trim() : "a manager";
  const when = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const note = `${ENTRY_MISTAKE} (was "${LOSS_LABELS[adj.reason] ?? adj.reason}", changed by ${name} on ${when})${
    adj.notes ? `: ${adj.notes}` : ""
  }`;

  const { error: updateError } = await supabase
    .from("stock_adjustments")
    .update({ reason: "other", notes: note })
    .eq("id", adjustmentId);
  if (updateError) return { ok: false, error: friendlyErrorMessage(updateError) };
  return { ok: true };
}
