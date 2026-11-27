"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { assertCanRefund, loadGuardedSession } from "@/lib/auth/guard";
import { LOYALTY_ENABLED } from "@/lib/loyalty/status";
import type { OrgSettings } from "@/types/database";

export type OrderActionResult =
  | { ok: true }
  | { ok: false; error: string };

const MANAGER_ROLES = new Set(["owner", "admin", "manager", "super_admin"]);

/**
 * Cancels and refunds must say why. The note is what an owner reads later to
 * understand money that went back out, so it is checked here as well as in
 * the dialogs.
 */
function checkReason(reason: string | null | undefined, what: "refund" | "cancel"): string | null {
  const text = (reason ?? "").trim();
  if (text.length < 3) {
    return what === "refund" ? "Add a reason for this refund." : "Add a reason for cancelling this sale.";
  }
  if (text.length > 300) return "Keep the reason under 300 characters.";
  return null;
}

/** An order line, only as much of it as unit maths needs. */
type UnitBearingItem = {
  quantity: number;
  unit_factor?: number | null;
  base_quantity?: number | null;
  unit_code?: string | null;
  unit_name?: string | null;
};

/**
 * Base units a line consumed.
 *
 * Prefers the GENERATED base_quantity column, falling back to
 * quantity * unit_factor and finally to quantity. The fallbacks matter for
 * rows read through a projection that didn't request base_quantity, and for
 * every line written before 00080 — where unit_factor is 1 and all three
 * expressions agree anyway.
 */
function baseQuantityOf(item: UnitBearingItem): number {
  if (item.base_quantity !== null && item.base_quantity !== undefined) {
    return Number(item.base_quantity);
  }
  return Number(item.quantity) * Number(item.unit_factor ?? 1);
}

/**
 * Verify a 4-digit PIN belongs to a manager-tier user in the caller's org.
 * Used to gate sensitive POS operations (refunds, voids, manual price
 * overrides, manual loyalty adjustments) when the org enables that policy.
 * Returns the verifying manager's user id so callers can attribute the action.
 */
export async function verifyManagerPinAction(
  pin: string
): Promise<{ ok: true; manager_id: string } | { ok: false; error: string }> {
  if (!/^\d{4}$/.test(pin)) {
    return { ok: false, error: "PIN must be 4 digits" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("verify_employee_pin", {
    p_plain_pin: pin,
    p_branch_id: null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as {
    match: boolean;
    user_id?: string;
    role?: string;
  };
  if (!result?.match || !result.user_id) {
    return { ok: false, error: "Invalid PIN" };
  }
  if (!MANAGER_ROLES.has((result.role ?? "").toLowerCase())) {
    return { ok: false, error: "PIN does not belong to a manager" };
  }
  return { ok: true, manager_id: result.user_id };
}

export type CancelOrderResult =
  | {
      ok: true;
      /** Cash the customer should be handed back. */
      cashBack: number;
      /** MoMo, card etc. the customer should be sent back. */
      otherBack: number;
      /** The sale's shift was already closed, so its count stays as recorded. */
      shiftClosed: boolean;
    }
  | { ok: false; error: string };

/**
 * Cancel an order. For mistakes: a sale rung up twice, the wrong item, a
 * customer who changed their mind at the counter.
 *
 *   1. Set order status to 'voided'
 *   2. Cancel its payments, so the shift's expected cash no longer counts
 *      them and the cashier hands the money straight back
 *   3. Restore inventory for each item, with stock adjustments for audit
 *   4. If customer was attached, reverse loyalty points
 *
 * Once the sale's shift is closed its drawer has been counted, so a cashier
 * can no longer cancel it: money going back is a Refund from then on. A
 * manager or owner still can (a duplicate found the next day), and the
 * closed shift keeps the figures it was closed with.
 */
export async function cancelOrder(
  orderId: string,
  reason: string
): Promise<CancelOrderResult> {
  const reasonError = checkReason(reason, "cancel");
  if (reasonError) return { ok: false, error: reasonError };
  const why = reason.trim();

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };
  const session = await loadGuardedSession();
  const role = (session.effectiveRole ?? "").toLowerCase();

  // Fetch order with items
  const { data: order, error: orderErr } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("id", orderId)
    .single();

  if (orderErr || !order) return { ok: false, error: "Order not found" };

  if (order.status === "voided" || order.status === "refunded") {
    return { ok: false, error: `Order is already ${order.status}` };
  }

  const wasCompleted = order.status === "completed";

  // The shift the sale was rung up in: that cashier's latest shift opened
  // before the sale.
  let shiftClosed = false;
  if (wasCompleted && order.cashier_id) {
    const { data: shift } = await supabase
      .from("shifts")
      .select("closed_at")
      .eq("cashier_id", order.cashier_id)
      .lte("opened_at", order.created_at)
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    shiftClosed = Boolean(shift?.closed_at);
  }
  if (shiftClosed && !MANAGER_ROLES.has(role)) {
    return {
      ok: false,
      error:
        "This sale's shift has been closed and counted. To give money back, use Refund. To fix a mistake, ask a manager.",
    };
  }

  // 1. Update order status
  // The reason joins any note the sale already had, so it shows on the
  // order page and travels with the order in exports.
  const cancelNote = `Cancelled: ${why}`;
  const { error: updateErr } = await supabase
    .from("orders")
    .update({
      status: "voided",
      notes: order.notes ? `${order.notes}\n${cancelNote}` : cancelNote,
    })
    .eq("id", orderId);

  if (updateErr) return { ok: false, error: friendlyErrorMessage(updateErr) };

  // 2. Cancel the payments. 'failed' is the payment_status that counts
  //    nowhere (shift cash, payment reports and balances all read
  //    'completed'); voided_at in provider_data says why, for the order page.
  let cashBack = 0;
  let otherBack = 0;
  const { data: paid } = await supabase
    .from("payments")
    .select("id, method, amount, provider_data")
    .eq("order_id", orderId)
    .eq("status", "completed")
    .gt("amount", 0);
  for (const p of paid ?? []) {
    const { error: payErr } = await supabase
      .from("payments")
      .update({
        status: "failed",
        provider_data: {
          ...((p.provider_data as Record<string, unknown> | null) ?? {}),
          voided_at: new Date().toISOString(),
          voided_by: session.effectiveUserId ?? user.id,
          void_reason: why,
        },
      })
      .eq("id", p.id);
    if (payErr) {
      console.error("[cancelOrder] payment void failed:", payErr);
      continue;
    }
    if (p.method === "cash") cashBack += Number(p.amount);
    else otherBack += Number(p.amount);
  }

  // 3. Restore stock for each item (only if order was completed — stock was decremented)
  if (wasCompleted) {
    for (const item of order.order_items) {
      // Put back exactly what the sale took: base_quantity, not the sold
      // quantity. Cancelling a 2-box sale must return 8 packets, and the
      // GENERATED column guarantees this is the same number that was
      // subtracted, whatever the pack setup looks like today.
      const baseQty = baseQuantityOf(item);

      const { data: inv } = await supabase
        .from("inventory")
        .select("id, quantity")
        .eq("branch_id", order.branch_id)
        .eq("product_id", item.product_id)
        .is("variant_id", item.variant_id ?? null)
        .maybeSingle();

      if (inv) {
        await supabase
          .from("inventory")
          .update({ quantity: inv.quantity + baseQty })
          .eq("id", inv.id);
      }

      // Log the reversal
      await supabase.from("stock_adjustments").insert({
        org_id: order.org_id,
        branch_id: order.branch_id,
        product_id: item.product_id,
        variant_id: item.variant_id ?? null,
        adjusted_by: user.id,
        quantity_change: baseQty,
        reason: "return" as const,
        // The profit report credits a stock return when its note holds
        // "Order <8 hex>" (a refund). A typed reason must never read as one,
        // or a cancelled sale's cost would come off cost of goods.
        notes: `Order cancelled - ${orderId.slice(0, 8)}: ${why.replace(/Order /g, "order ")}`,
        unit_code: item.unit_code ?? null,
        unit_name: item.unit_name ?? null,
        unit_factor: Number(item.unit_factor ?? 1),
      });
    }

    // 4. Reverse loyalty points if customer was attached
    if (LOYALTY_ENABLED && order.customer_id) {
      const pointsToRemove = Math.floor(order.total_amount);
      const { data: cust } = await supabase
        .from("customers")
        .select("loyalty_points")
        .eq("id", order.customer_id)
        .single();

      if (cust) {
        await supabase
          .from("customers")
          .update({
            loyalty_points: Math.max(0, cust.loyalty_points - pointsToRemove),
          })
          .eq("id", order.customer_id);
      }
    }
  }

  return { ok: true, cashBack, otherBack, shiftClosed };
}

export type RefundOrderInput = {
  order_id: string;
  items: { order_item_id: string; quantity: number }[];
  /** Optional refund-method override. Defaults to the original order's first payment method. */
  refund_method?: import("@/types/database").PaymentMethod;
  /** Manager PIN — required when org settings demand it for refunds. */
  manager_pin?: string;
  /** Why. Required: visible in the refund payment provider_data, the
      stock adjustment and the order page. */
  reason?: string;
};

/**
 * Refund an order (full or partial):
 *   1. Optionally verify a manager PIN (when org policy requires it)
 *   2. Create a refund payment record (negative amount)
 *   3. Restore stock for refunded items
 *   4. If all items refunded → set status to 'refunded'
 *   5. Reverse loyalty points (and write a ledger entry)
 *   6. For cash refunds during an open shift, record a cash_movements row
 */
export async function refundOrder(
  orderIdOrInput: string | RefundOrderInput,
  itemsToRefundLegacy?: { order_item_id: string; quantity: number }[]
): Promise<OrderActionResult> {
  // Backwards-compat: original signature was (orderId, items[]).
  const input: RefundOrderInput =
    typeof orderIdOrInput === "string"
      ? { order_id: orderIdOrInput, items: itemsToRefundLegacy ?? [] }
      : orderIdOrInput;

  // Cashiers never refund, whichever account the device is signed in as.
  const guard = await assertCanRefund();
  if (!guard.ok) return guard;

  const reasonError = checkReason(input.reason, "refund");
  if (reasonError) return { ok: false, error: reasonError };
  input.reason = input.reason!.trim();
  // The PIN-punched cashier if there is one, else the session user.
  const effectiveRole = (guard.ctx.effectiveRole ?? "").toLowerCase();

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  // Fetch order + caller's org settings in parallel
  const [orderResult, profileResult] = await Promise.all([
    supabase
      .from("orders")
      .select("*, order_items(*), payments(*)")
      .eq("id", input.order_id)
      .single(),
    supabase.from("profiles").select("org_id, role").eq("id", user.id).single(),
  ]);

  if (orderResult.error || !orderResult.data) {
    return { ok: false, error: "Order not found" };
  }
  const order = orderResult.data;
  const callerProfile = profileResult.data as { org_id: string; role: string } | null;
  if (!callerProfile) return { ok: false, error: "Profile not found" };

  if (order.status !== "completed") {
    return { ok: false, error: "Only completed orders can be refunded" };
  }
  // A refund pays money back. On a part-paid sale some of that money was
  // never received, so settle the balance first (migration 00094).
  const owing = Number((order as { balance_due?: number }).balance_due ?? 0);
  if (owing > 0.005) {
    return {
      ok: false,
      error: `This sale still has GH₵ ${owing.toFixed(2)} owing. Collect the balance before refunding it.`,
    };
  }

  // Org-policy: manager PIN gate for refunds when configured.
  const { data: orgRow } = await supabase
    .from("organisations")
    .select("settings")
    .eq("id", callerProfile.org_id)
    .single();

  const settings = (orgRow?.settings ?? {}) as Partial<OrgSettings>;
  // Judged on the effective role: on a shared till the session belongs to
  // the manager who unlocked it, not to whoever is serving.
  const callerIsManager = MANAGER_ROLES.has(effectiveRole);
  let approvedBy = user.id;

  if (settings.refund_requires_manager_pin && !callerIsManager) {
    if (!input.manager_pin) {
      return { ok: false, error: "Manager PIN required to authorise this refund" };
    }
    const verified = await verifyManagerPinAction(input.manager_pin);
    if (!verified.ok) return { ok: false, error: verified.error };
    approvedBy = verified.manager_id;
  }

  // Calculate refund amount
  type OrderItemRow = {
    id: string;
    product_id: string;
    variant_id: string | null;
    product_name: string;
    /** In the unit sold. A refund of "1" against a box line is one BOX. */
    quantity: number;
    unit_price: number;
    total_amount: number;
    unit_code: string | null;
    unit_name: string | null;
    unit_factor: number | null;
    base_quantity: number | null;
  };
  const itemsMap = new Map<string, OrderItemRow>(
    order.order_items.map((i: OrderItemRow) => [i.id, i])
  );

  let refundTotal = 0;
  for (const refundItem of input.items) {
    const original = itemsMap.get(refundItem.order_item_id);
    if (!original) continue;

    if (refundItem.quantity > original.quantity) {
      return {
        ok: false,
        error: `Cannot refund more than ordered for "${original.product_name}"`,
      };
    }
    const unitTotal = original.total_amount / original.quantity;
    refundTotal += unitTotal * refundItem.quantity;
  }

  if (refundTotal <= 0) {
    return { ok: false, error: "No items selected for refund" };
  }

  const refundMethod =
    input.refund_method ?? order.payments?.[0]?.method ?? "cash";

  // 1. Create refund payment record
  const { error: payErr } = await supabase.from("payments").insert({
    order_id: input.order_id,
    org_id: order.org_id,
    method: refundMethod,
    amount: -refundTotal,
    status: "refunded",
    provider_ref: null,
    provider_data: {
      refunded_by: user.id,
      approved_by: approvedBy,
      refunded_at: new Date().toISOString(),
      reason: input.reason ?? null,
    },
  });

  if (payErr) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        payErr,
        "Couldn't record the refund payment. Please try again."
      ),
    };
  }

  // 2. Restore stock for refunded items
  for (const refundItem of input.items) {
    const original = itemsMap.get(refundItem.order_item_id);
    if (!original) continue;

    // refundItem.quantity is in the line's OWN unit — the refund UI counts in
    // whatever was sold — so it converts through the same factor the sale
    // used. Taking it as base units would return one packet for a refunded
    // box and quietly lose three.
    const factor = Number(original.unit_factor ?? 1);
    const baseQty = refundItem.quantity * factor;

    const { data: inv } = await supabase
      .from("inventory")
      .select("id, quantity")
      .eq("branch_id", order.branch_id)
      .eq("product_id", original.product_id)
      .is("variant_id", original.variant_id ?? null)
      .maybeSingle();

    if (inv) {
      await supabase
        .from("inventory")
        .update({ quantity: inv.quantity + baseQty })
        .eq("id", inv.id);
    }

    await supabase.from("stock_adjustments").insert({
      org_id: order.org_id,
      branch_id: order.branch_id,
      product_id: original.product_id,
      variant_id: original.variant_id ?? null,
      adjusted_by: user.id,
      quantity_change: baseQty,
      reason: "return" as const,
      notes: `Refund - Order ${input.order_id.slice(0, 8)}`,
      unit_code: original.unit_code ?? null,
      unit_name: original.unit_name ?? null,
      unit_factor: factor,
    });
  }

  // 3. Full refund? Mark the order accordingly.
  const isFullRefund =
    input.items.length === order.order_items.length &&
    input.items.every((ri) => {
      const original = itemsMap.get(ri.order_item_id);
      return original && ri.quantity >= original.quantity;
    });

  if (isFullRefund) {
    await supabase
      .from("orders")
      .update({ status: "refunded" })
      .eq("id", input.order_id);
  }

  // 4. Reverse loyalty points proportionally + write ledger entry.
  if (LOYALTY_ENABLED && order.customer_id) {
    const earnRate =
      settings.loyalty?.earn_points_per_unit ?? 1;
    const pointsToRemove = Math.floor(refundTotal * earnRate);

    if (pointsToRemove > 0) {
      const { data: cust } = await supabase
        .from("customers")
        .select("loyalty_points")
        .eq("id", order.customer_id)
        .single();

      if (cust) {
        const newBalance = Math.max(0, cust.loyalty_points - pointsToRemove);
        await supabase
          .from("customers")
          .update({ loyalty_points: newBalance })
          .eq("id", order.customer_id);

        await supabase.from("loyalty_ledger").insert({
          org_id: order.org_id,
          customer_id: order.customer_id,
          event: "reverse",
          points: -pointsToRemove,
          order_id: input.order_id,
          amount: refundTotal,
          notes: input.reason
            ? `Refund: ${input.reason}`
            : "Refund reversal",
          created_by: user.id,
        });
      }
    }
  }

  // 5. If refunding cash during the cashier's open shift, log a cash movement.
  if (refundMethod === "cash") {
    const { data: openShift } = await supabase
      .from("shifts")
      .select("id, branch_id")
      .eq("cashier_id", user.id)
      .is("closed_at", null)
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (openShift) {
      await supabase.from("cash_movements").insert({
        org_id: order.org_id,
        branch_id: openShift.branch_id,
        shift_id: openShift.id,
        type: "refund",
        amount: refundTotal,
        reason: input.reason ?? "Order refund",
        notes: `Order ${input.order_id.slice(0, 8)}`,
        recorded_by: user.id,
        order_id: input.order_id,
      });
    }
  }

  return { ok: true };
}
