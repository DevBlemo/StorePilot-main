"use server";

import { createClient } from "@/lib/supabase/server";
import { receiptLogoUrl } from "@/lib/receipts/logo";
import { sendEmail } from "@/lib/email/send";
import { OrderReceiptEmail } from "@/lib/email/templates/order-receipt";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { LOYALTY_ENABLED } from "@/lib/loyalty/status";
import type { OrgSettings, PaymentMethod } from "@/types/database";
import {
  canAdjustPrices,
  canSellBelowCost,
  type RoleRow,
} from "@/lib/auth/permissions";

export type CheckoutInput = {
  branch_id: string;
  cashier_id: string;
  customer_id?: string | null;
  currency: string;
  offline_id: string;
  notes?: string;
  items: CheckoutItem[];
  payments: CheckoutPayment[];
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  /** Loyalty points already debited from the customer's balance against this
      cart (via `redeem_loyalty_points`). The checkout link them to the order
      via the ledger but does NOT debit again. */
  loyalty_points_redeemed?: number;
  /**
   * The customer is paying part now and owes the rest. Payments may then
   * fall short of the total; the gap becomes the order's balance_due
   * (migration 00094) and is collected later with recordBalancePayment.
   * Needs a customer on the sale, so there is someone to collect from.
   * Without this flag a short payment is refused, as it always was.
   */
  allow_balance?: boolean;
  /** Present only when the sale is being entered by hand from the Sales
      module instead of rung up at the till. Absent for every POS path, so
      terminal behaviour is unchanged. See src/lib/sales/actions.ts. */
  manual?: ManualSaleContext;
};

/**
 * The two ways a hand-entered sale legitimately differs from a till sale.
 * Everything else — order, items, payments, inventory, loyalty, receipt —
 * runs through the identical code below, which is the point: a manual sale
 * is a real sale, not a parallel record type.
 */
export type ManualSaleContext = {
  /** When the sale actually happened. Defaults to now. Validated by the
      caller; this module only applies it. */
  occurred_at?: string;
  /** Record the sale even when a tracked product shows less stock than the
      line calls for, booking the shortfall in as a count correction rather
      than refusing. A newly onboarded org has real sales to enter before it
      has ever loaded an opening count. */
  allow_oversell?: boolean;
  /**
   * Leave stock completely alone: no decrement, no adjustment rows, no
   * shortfall corrections.
   *
   * For migrated history, not for anything rung up today. A sale from six
   * months ago already took its goods off the shelf back then, and today's
   * count reflects that — so replaying it against current stock would
   * subtract the same units a second time and leave the branch reading
   * deeply negative. The sale is still a real sale everywhere else: revenue,
   * order history, reports, payments and customer totals all include it.
   */
  skip_inventory?: boolean;
};

export type CheckoutItem = {
  product_id: string;
  variant_id?: string | null;
  product_name: string;
  /** In the unit being SOLD — 2 means two boxes when sold by the box. Pairs
      with unit_price, so quantity * unit_price is still the line subtotal. */
  quantity: number;
  unit_price: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  notes?: string;
  /** Kept verbatim on the order item. Used by the sales import to preserve
      per-line figures a sheet carried that the sale itself has no field for,
      such as the profit the book recorded against the line. */
  metadata?: Record<string, unknown>;
  /**
   * Which pack size this line is sold in (a `product_units.code`). Absent or
   * null means the product's base unit, which is every sale before multi-unit
   * support and every sale of a single-unit product.
   *
   * Note there is no `unit_factor` here on purpose. The conversion rate is
   * resolved server-side from the catalogue; a client that could state its own
   * would be able to take four packets off the shelf while paying for one.
   */
  unit_code?: string | null;
};

export type CheckoutPayment = {
  method: PaymentMethod;
  /** Amount APPLIED to the sale — NOT the cash tendered. For cash, the
      tendered amount and change live in provider_data {tendered, change_due}
      so payment rows sum to the order total and the shift RPCs' expected_cash
      (which sums cash payment rows) stays correct. */
  amount: number;
  provider_ref?: string;
  /** Method-specific capture: cash {tendered, change_due};
      mobile_money {momo_network?: "mtn"|"telecel"|"at", momo_phone?: string}. */
  provider_data?: Record<string, unknown>;
};

export type CheckoutResult =
  | {
      ok: true;
      order_id: string;
      /** Lines whose recorded stock fell short and had to be booked in. */
      corrections?: number;
    }
  | { ok: false; error: string };

/**
 * Process a complete checkout:
 *   1. Check stock levels (till sales never stop on stock: see below)
 *   2. Create order + order_items + payments
 *   3. Decrement inventory for each item
 *   4. Log stock adjustments for audit trail
 */
export async function processCheckout(
  input: CheckoutInput
): Promise<CheckoutResult> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .single();
  if (!profile) return { ok: false, error: "Profile not found" };

  const orgId = profile.org_id;

  // The cashier_id may differ from auth.uid() when a cashier is signed in
  // at the till via PIN on top of a Manager/Owner device session. Verify
  // the cashier belongs to the same org — never trust the client.
  if (input.cashier_id !== user.id) {
    const { data: cashier } = await supabase
      .from("profiles")
      .select("org_id, is_active")
      .eq("id", input.cashier_id)
      .maybeSingle();
    if (!cashier || cashier.org_id !== orgId) {
      return { ok: false, error: "Invalid cashier for this organisation" };
    }
    if (!cashier.is_active) {
      return { ok: false, error: "Cashier account is deactivated" };
    }
  }

  // ── Idempotency ──
  // offline_id is the sale's identity, generated when the cart was started
  // and kept across reloads. A sale already recorded under it — a retry after
  // a dropped response, a reload mid-checkout, an offline replay — returns
  // that order instead of charging and decrementing stock a second time.
  if (input.offline_id) {
    const { data: existing } = await supabase
      .from("orders")
      .select("id")
      .eq("offline_id", input.offline_id)
      .maybeSingle();
    if (existing?.id) return { ok: true, order_id: existing.id as string };
  }

  // ── Step 0: Resolve pack sizes from the catalogue ──
  // Everything downstream works in base units, so this has to happen before
  // any stock is read or written. One query for the whole cart.
  const resolvedUnits = await resolveLineUnits(supabase, orgId, input.items);
  if (!resolvedUnits.ok) return { ok: false, error: resolvedUnits.error };
  const lineUnits = resolvedUnits.units;

  // ── Step 0b: Negotiated prices ──
  // The till books a lowered price as a line discount and a raised one as a
  // higher line price. Only people allowed to change prices may send one,
  // never below cost unless they may see cost, and each is stamped with who
  // did it. Manual back-office entries are
  // exempt: they record history, not a sale being negotiated now.
  let lineMetadata: (Record<string, unknown> | undefined)[] = input.items.map(
    (i) => i.metadata
  );
  if (!input.manual) {
    const priced = await checkNegotiatedPrices(
      supabase,
      orgId,
      input,
      lineUnits,
      user.id
    );
    if (!priced.ok) return { ok: false, error: priced.error };
    lineMetadata = priced.metadata;
  }

  // ── Step 1: Validate stock levels ──
  // A sale at the till always goes through, whatever the system says is in
  // stock: the cashier is holding the item, so the record is what's wrong.
  // Step 5 books the shortfall in as a count correction (stock settles at
  // zero, the product shows as out of stock, and the history says why).
  // Hand-entered sales keep their explicit allow_oversell choice.
  const oversell = !input.manual || !!input.manual.allow_oversell;
  for (const [index, item] of input.items.entries()) {
    const line = lineUnits[index];
    const baseNeeded = item.quantity * line.factor;

    const { data: inv } = await supabase
      .from("inventory")
      .select("quantity")
      .eq("branch_id", input.branch_id)
      .eq("product_id", item.product_id)
      .is("variant_id", item.variant_id ?? null)
      .maybeSingle();

    // If inventory is tracked and would go negative, block the sale
    if (inv && inv.quantity < baseNeeded) {
      // Check if product tracks inventory
      const { data: product } = await supabase
        .from("products")
        .select("track_inventory, name, unit")
        .eq("id", item.product_id)
        .single();

      // A hand-entered sale may legitimately outrun the books — the goods
      // left the shelf before anyone loaded an opening count. Step 5 books
      // the difference in as a correction instead of refusing here.
      if (
        product?.track_inventory &&
        !oversell &&
        !input.manual?.skip_inventory
      ) {
        // Quote both figures when a pack is involved: "2 Boxes (8 packets)"
        // is the only form that tells a cashier holding a box what went
        // wrong, and a bare packet count is the only form that reconciles
        // against the shelf.
        const baseUnit = product.unit ?? "";
        const requested =
          line.factor === 1
            ? `${item.quantity} ${baseUnit}`.trim()
            : `${item.quantity} × ${line.name} (${baseNeeded} ${baseUnit})`.trim();
        return {
          ok: false,
          error: `Insufficient stock for "${product.name}". Available: ${inv.quantity} ${baseUnit}, requested: ${requested}`,
        };
      }
    }
  }

  // Payments must cover the order total. Lenient on OVERpayment: offline
  // queue entries created before the applied-amount convention recorded
  // cash rows as amount = tendered, and they must still replay cleanly.
  const paidTotal = input.payments.reduce((sum, p) => sum + p.amount, 0);
  if (paidTotal < input.total_amount - 0.05) {
    if (!input.allow_balance) {
      return {
        ok: false,
        error: "Payments don't cover the order total.",
      };
    }
    if (!input.customer_id) {
      return {
        ok: false,
        error: "Add the customer to the sale before leaving a balance owing.",
      };
    }
    if (input.payments.some((p) => !(p.amount > 0))) {
      return { ok: false, error: "Each payment must be more than zero." };
    }
    // Without migration 00094 nothing would record what is owed, and the
    // sale would look fully paid. Refuse rather than lose the debt.
    const { error: colError } = await supabase
      .from("orders")
      .select("balance_due")
      .limit(1);
    if (colError) {
      return {
        ok: false,
        error:
          "Part payments need a one-time database update (migration 00094). Take the full amount for now.",
      };
    }
  }

  // ── Step 2: Create the order ──
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .insert({
      org_id: orgId,
      branch_id: input.branch_id,
      customer_id: input.customer_id ?? null,
      cashier_id: input.cashier_id,
      status: "completed",
      source: "pos",
      subtotal: input.subtotal,
      discount_amount: input.discount_amount,
      tax_amount: input.tax_amount,
      total_amount: input.total_amount,
      currency: input.currency,
      notes: input.notes ?? null,
      sync_status: "synced",
      offline_id: input.offline_id,
      // Backdating a hand-entered sale. Every sales report keys off
      // orders.created_at, so setting it here is what puts the sale in the
      // right day's figures rather than the day it was typed in.
      ...(input.manual?.occurred_at
        ? { created_at: input.manual.occurred_at }
        : {}),
    })
    .select("id")
    .single();

  if (orderError) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        orderError,
        "Couldn't complete the sale. Please try again."
      ),
    };
  }

  // ── Cost at sale time ──
  // Each line records what one base unit cost the business right now, so
  // profit reports use the cost of THIS sale — editing a product's cost later
  // must not rewrite past margins. No cost on the product → recorded as null
  // ("missing"), never as zero, which reports would read as pure profit.
  const { data: costRows } = await supabase
    .from("products")
    .select("id, cost_price")
    .in("id", [...new Set(input.items.map((i) => i.product_id))]);
  const costById = new Map(
    (costRows ?? []).map((r) => [
      r.id as string,
      Number(r.cost_price) > 0 ? Number(r.cost_price) : null,
    ])
  );

  // ── Step 3: Create order items ──
  // unit_* is stamped from the server-resolved pack, not from the request.
  // base_quantity is GENERATED from quantity * unit_factor, so the stock a
  // line consumed can never drift from the line itself.
  const orderItems = input.items.map((item, index) => ({
    order_id: order.id,
    org_id: orgId,
    product_id: item.product_id,
    variant_id: item.variant_id ?? null,
    product_name: item.product_name,
    quantity: item.quantity,
    unit_price: item.unit_price,
    discount_amount: item.discount_amount,
    tax_amount: item.tax_amount,
    total_amount: item.total_amount,
    notes: item.notes ?? null,
    metadata: lineMetadata[index] ?? {},
    unit_code: lineUnits[index].code,
    unit_name: lineUnits[index].name,
    unit_factor: lineUnits[index].factor,
    unit_cost: costById.get(item.product_id) ?? null,
  }));

  let { error: itemsError } = await supabase
    .from("order_items")
    .insert(orderItems);
  // Before migration 00092 there is no unit_cost column: record the sale
  // without it rather than refuse it.
  if (
    itemsError &&
    (itemsError.code === "PGRST204" ||
      itemsError.code === "42703" ||
      /unit_cost/.test(itemsError.message))
  ) {
    ({ error: itemsError } = await supabase
      .from("order_items")
      .insert(
        orderItems.map((row) => {
          const rest: Partial<typeof row> = { ...row };
          delete rest.unit_cost;
          return rest;
        })
      ));
  }

  if (itemsError) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        itemsError,
        "Couldn't save the items on this sale. Please try again."
      ),
    };
  }

  // ── Step 4: Create payment records ──
  const payments = input.payments.map((p) => ({
    order_id: order.id,
    org_id: orgId,
    method: p.method,
    amount: p.amount,
    status: "completed" as const,
    provider_ref: p.provider_ref ?? null,
    provider_data: p.provider_data ?? {},
  }));

  const { error: payError } = await supabase.from("payments").insert(payments);

  if (payError) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        payError,
        "Couldn't record the payment. Please try again."
      ),
    };
  }

  // ── Step 5: Decrement inventory + log adjustments ──
  // Skipped wholesale for migrated history, whose goods left the shelf long
  // before today's count was taken. See ManualSaleContext.skip_inventory.
  let corrections = 0;
  const inventoryLines = input.manual?.skip_inventory
    ? []
    : input.items.map((item, index) => ({ item, unit: lineUnits[index] }));

  for (const { item, unit } of inventoryLines) {
    // Everything from here down is in BASE units. Selling one Box of four
    // takes four off the shelf — that conversion is the entire feature, and
    // this is the only place in the sale path where stock actually moves.
    const baseQty = item.quantity * unit.factor;

    const { data: inv } = await supabase
      .from("inventory")
      .select("id, quantity")
      .eq("branch_id", input.branch_id)
      .eq("product_id", item.product_id)
      .is("variant_id", item.variant_id ?? null)
      .maybeSingle();

    if (inv) {
      // Units sold beyond what the system recorded. Non-zero only when the
      // shelf held more than the books (see Step 1).
      const shortfall = oversell
        ? Math.max(0, baseQty - inv.quantity)
        : 0;

      // Book the missing units in *before* the sale consumes them, so the
      // stock ledger reads "+3 found, -8 sold" and settles at zero instead
      // of silently going negative. Someone reading the history later can
      // see exactly where the discrepancy was introduced.
      if (shortfall > 0) {
        corrections += 1;
        await supabase.from("stock_adjustments").insert({
          org_id: orgId,
          branch_id: input.branch_id,
          product_id: item.product_id,
          variant_id: item.variant_id ?? null,
          adjusted_by: input.cashier_id,
          quantity_change: shortfall,
          reason: "count_correction",
          notes: input.manual
            ? `Recorded stock was short by ${shortfall} when a sale was entered by hand`
            : `Sold ${shortfall} more than recorded stock at the till - Order ${order.id.slice(0, 8)}`,
          ...(input.manual?.occurred_at
            ? { created_at: input.manual.occurred_at }
            : {}),
        });
      }

      // Decrement stock
      await supabase
        .from("inventory")
        .update({ quantity: inv.quantity + shortfall - baseQty })
        .eq("id", inv.id);

      // Log the adjustment for audit trail. quantity_change stays in base
      // units — every other writer and reader of this table agrees on that —
      // and the unit_* columns carry what the cashier actually rang up so the
      // history can say "-8 (2 Boxes)".
      await supabase.from("stock_adjustments").insert({
        org_id: orgId,
        branch_id: input.branch_id,
        product_id: item.product_id,
        variant_id: item.variant_id ?? null,
        adjusted_by: input.cashier_id,
        quantity_change: -baseQty,
        reason: "other",
        notes: `Sale - Order ${order.id.slice(0, 8)}`,
        unit_code: unit.code,
        unit_name: unit.name,
        unit_factor: unit.factor,
        ...(input.manual?.occurred_at
          ? { created_at: input.manual.occurred_at }
          : {}),
      });
    }
  }

  // ── Step 6: Update customer stats + loyalty (if a customer was attached) ──
  if (input.customer_id) {
    const { data: cust } = await supabase
      .from("customers")
      .select("loyalty_points")
      .eq("id", input.customer_id)
      .single();

    if (cust) {
      // Resolve earn rate from org settings; default 1pt per GHS spent.
      const { data: orgRow } = await supabase
        .from("organisations")
        .select("settings")
        .eq("id", orgId)
        .single();
      const settings = (orgRow?.settings ?? {}) as Partial<OrgSettings>;
      const earnRate = settings.loyalty?.earn_points_per_unit ?? 1;
      const pointsEarned = LOYALTY_ENABLED
        ? Math.floor(input.total_amount * earnRate)
        : 0;

      await supabase
        .from("customers")
        .update({
          last_purchase_at: new Date().toISOString(),
          loyalty_points: cust.loyalty_points + pointsEarned,
        })
        .eq("id", input.customer_id);

      if (pointsEarned > 0) {
        await supabase.from("loyalty_ledger").insert({
          org_id: orgId,
          customer_id: input.customer_id,
          event: "earn",
          points: pointsEarned,
          order_id: order.id,
          amount: input.total_amount,
          notes: `Earned at checkout`,
          created_by: input.cashier_id,
        });
      }

      // Backfill the order_id on the redemption ledger row that was written
      // earlier when the cashier hit "Redeem" before checkout completed.
      if (input.loyalty_points_redeemed && input.loyalty_points_redeemed > 0) {
        await supabase
          .from("loyalty_ledger")
          .update({ order_id: order.id })
          .eq("customer_id", input.customer_id)
          .eq("event", "redeem")
          .is("order_id", null)
          .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
      }
    }
  }

  // ── Step 7: Email receipt if the customer has an address on file ──
  // Fire-and-forget. Cash walk-ins (no customer_id) skip silently. A
  // delivery failure must not unwind the completed sale.
  if (input.customer_id) {
    void sendOrderReceiptEmail({
      orderId: order.id,
      orgId: orgId,
      customerId: input.customer_id,
      branchId: input.branch_id,
      currency: input.currency,
      items: input.items.map((item, index) => ({
        ...item,
        unit_name: lineUnits[index].name,
      })),
      subtotal: input.subtotal,
      discount: input.discount_amount,
      tax: input.tax_amount,
      total: input.total_amount,
      payments: input.payments,
    });
  }

  return { ok: true, order_id: order.id, corrections };
}

/** Money compared to the cent, with room for 4-decimal catalogue prices. */
const PRICE_EPS = 0.005;

/**
 * Validate and stamp negotiated prices on a POS sale.
 *
 * A line whose discount_amount is above zero is a negotiated price: the
 * cashier agreed (unit_price × quantity − discount) ÷ quantity per unit. Such
 * a line is refused unless the seller may change prices (role grant or the
 * owner's individual grant), and refused below cost unless they may see cost.
 *
 * A raised price arrives as a unit_price above the catalogue with no
 * discount, and the till declares it (metadata.price_adjustment). It needs
 * the same permission. An undeclared line above the catalogue is left alone:
 * that is an offline sale replayed after the catalogue price dropped.
 *
 * Accepted lines get `metadata.price_adjustment` — original price, agreed
 * price, discount and the seller — computed here, never taken from the client
 * apart from the free-text reason.
 *
 * A line charged under the catalogue price WITHOUT a declared discount is
 * recorded with `metadata.price_mismatch` rather than refused. An offline
 * sale replays this action after reconnecting, and the catalogue price may
 * have risen in between; refusing would leave a real sale stuck unsynced.
 * Flagging keeps the sale and still makes the gap visible to an audit.
 */
async function checkNegotiatedPrices(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  input: CheckoutInput,
  units: ResolvedUnit[],
  /** The signed-in account. Its rights cap the named seller's (see below). */
  sessionUserId: string
): Promise<
  | { ok: true; metadata: (Record<string, unknown> | undefined)[] }
  | { ok: false; error: string }
> {
  const { data: products, error } = await supabase
    .from("products")
    .select("id, name, base_price, cost_price")
    .eq("org_id", orgId)
    .in("id", [...new Set(input.items.map((i) => i.product_id))]);
  if (error) {
    return {
      ok: false,
      error: friendlyErrorMessage(error, "Couldn't check prices. Please try again."),
    };
  }
  const byId = new Map(
    (products ?? []).map((p) => [
      p.id as string,
      {
        name: p.name as string,
        base_price: Number(p.base_price ?? 0),
        cost_price: Number(p.cost_price ?? 0),
      },
    ])
  );

  // Who is selling, and what they're allowed — looked up once, and only if
  // some line actually carries a negotiated price.
  let seller: { canAdjust: boolean; belowCost: boolean } | null = null;
  const loadSeller = async () => {
    if (seller) return seller;
    // Both the named seller (cashier_id — sent by the till, so not proof of
    // anything) and the signed-in account must be allowed. On a manager's
    // tablet with a cashier punched in, the manager can and the cashier
    // decides. A cashier on their own login can't name the owner as seller
    // to borrow the owner's rights.
    const ids = Array.from(new Set([input.cashier_id, sessionUserId]));
    const [{ data: roles }, withFlag] = await Promise.all([
      supabase.from("custom_roles").select("name, permissions").eq("org_id", orgId),
      supabase.from("profiles").select("id, role, can_apply_discounts").in("id", ids),
    ]);
    // Before migration 00088 the column doesn't exist; read roles alone and
    // treat the individual grant as off.
    const profiles = (withFlag.error
      ? (await supabase.from("profiles").select("id, role").in("id", ids)).data
      : withFlag.data) as { id: string; role: string | null; can_apply_discounts?: boolean }[] | null;
    const rows = roles as RoleRow[] | null;
    const everyone = ids.map((id) => profiles?.find((p) => p.id === id));
    seller = {
      canAdjust: everyone.every(
        (p) => !!p && canAdjustPrices(p.role, rows, !!p.can_apply_discounts)
      ),
      belowCost: everyone.every((p) => !!p && canSellBelowCost(p.role, rows)),
    };
    return seller;
  };

  const metadata: (Record<string, unknown> | undefined)[] = [];
  for (const [index, item] of input.items.entries()) {
    const product = byId.get(item.product_id);
    const unit = units[index];
    const meta: Record<string, unknown> = { ...(item.metadata ?? {}) };
    // Only the server writes these; whatever the client put there is dropped.
    const clientReason =
      typeof (meta.price_adjustment as { reason?: unknown } | undefined)?.reason ===
      "string"
        ? String((meta.price_adjustment as { reason: string }).reason).trim().slice(0, 200)
        : "";
    const declared = meta.price_adjustment !== undefined;
    delete meta.price_adjustment;
    delete meta.price_mismatch;

    const qty = Number(item.quantity);
    const unitPrice = Number(item.unit_price);
    const discount = Number(item.discount_amount ?? 0);
    const gross = unitPrice * qty;

    if (!(discount >= -PRICE_EPS) || discount > gross + PRICE_EPS) {
      return {
        ok: false,
        error: `The price entered for "${item.product_name}" isn't valid.`,
      };
    }

    if (discount > PRICE_EPS && qty > 0) {
      const who = await loadSeller();
      if (!who.canAdjust) {
        return {
          ok: false,
          error: `You don't have permission to change the price of "${item.product_name}". Ask the owner to allow price changes for you.`,
        };
      }
      const agreed = (gross - discount) / qty;
      if (!(agreed > 0)) {
        return {
          ok: false,
          error: `The price of "${item.product_name}" must be more than zero.`,
        };
      }
      const costPerUnit = (product?.cost_price ?? 0) * unit.factor;
      if (costPerUnit > 0 && agreed < costPerUnit - PRICE_EPS && !who.belowCost) {
        return {
          ok: false,
          error: `"${item.product_name}" can't be sold below the minimum allowed price.`,
        };
      }
      meta.price_adjustment = {
        original_unit_price: unitPrice,
        agreed_unit_price: Math.round(agreed * 10000) / 10000,
        discount_per_unit: Math.round((unitPrice - agreed) * 10000) / 10000,
        discount_amount: Math.round(discount * 100) / 100,
        discount_percent:
          unitPrice > 0
            ? Math.round(((unitPrice - agreed) / unitPrice) * 10000) / 100
            : null,
        adjusted_by: input.cashier_id,
        reason: clientReason || null,
        recorded_at: new Date().toISOString(),
      };
    }

    if (product) {
      const catalogue = unit.price ?? product.base_price * unit.factor;
      if (declared && discount <= PRICE_EPS && qty > 0 && unitPrice > catalogue + PRICE_EPS) {
        const who = await loadSeller();
        if (!who.canAdjust) {
          return {
            ok: false,
            error: `You don't have permission to change the price of "${item.product_name}". Ask the owner to allow price changes for you.`,
          };
        }
        meta.price_adjustment = {
          original_unit_price: catalogue,
          agreed_unit_price: Math.round(unitPrice * 10000) / 10000,
          // Negative: the customer paid more than the catalogue price.
          discount_per_unit: Math.round((catalogue - unitPrice) * 10000) / 10000,
          discount_amount: 0,
          discount_percent:
            catalogue > 0
              ? Math.round(((catalogue - unitPrice) / catalogue) * 10000) / 100
              : null,
          direction: "increase",
          adjusted_by: input.cashier_id,
          reason: clientReason || null,
          recorded_at: new Date().toISOString(),
        };
      }
      if (unitPrice < catalogue - PRICE_EPS) {
        meta.price_mismatch = {
          catalogue_unit_price: catalogue,
          charged_unit_price: unitPrice,
          seller: input.cashier_id,
        };
      }
    }

    metadata.push(Object.keys(meta).length > 0 ? meta : undefined);
  }

  return { ok: true, metadata };
}

/** What a line resolved to, in the shape the order item and stock write need. */
type ResolvedUnit = {
  /** null for the base unit — stored as-is on order_items.unit_code. */
  code: string | null;
  /** Display label. Falls back to the product's own unit for base lines. */
  name: string | null;
  /** Base units per sold unit. Always 1 for base lines. */
  factor: number;
  /** The pack's own catalogue price, when it has one. null = base × factor. */
  price: number | null;
};

/**
 * Turn each line's `unit_code` into an authoritative conversion factor.
 *
 * The client sends only a code; the factor comes from `product_units` here.
 * That split is the security boundary of this feature — a request that could
 * carry its own factor could pay for one packet and walk out with a box.
 *
 * An unrecognised code is a hard failure rather than a fall back to 1. Falling
 * back would look like a successful sale while quietly under-deducting stock,
 * and a silent inventory drift is far worse than a refused sale.
 */
async function resolveLineUnits(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  items: CheckoutItem[]
): Promise<
  { ok: true; units: ResolvedUnit[] } | { ok: false; error: string }
> {
  const base: ResolvedUnit = { code: null, name: null, factor: 1, price: null };

  // Fast path: no line names a pack, so nothing needs looking up. This is
  // every sale in a single-unit shop, and it costs zero extra queries.
  const coded = items.filter((i) => !!i.unit_code);
  if (coded.length === 0) return { ok: true, units: items.map(() => base) };

  const { data, error } = await supabase
    .from("product_units")
    .select("product_id, code, name, factor, price")
    .eq("org_id", orgId)
    .eq("is_active", true)
    .in("product_id", [...new Set(coded.map((i) => i.product_id))]);

  if (error) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        error,
        "Couldn't check this item's pack sizes. Please try again."
      ),
    };
  }

  const byKey = new Map<
    string,
    { name: string; factor: number; price: number | null }
  >();
  for (const row of (data ?? []) as {
    product_id: string;
    code: string;
    name: string;
    factor: number;
    price: number | null;
  }[]) {
    byKey.set(`${row.product_id}:${row.code}`, {
      name: row.name,
      factor: Number(row.factor),
      price: row.price === null || row.price === undefined ? null : Number(row.price),
    });
  }

  const units: ResolvedUnit[] = [];
  for (const item of items) {
    if (!item.unit_code) {
      units.push(base);
      continue;
    }
    const match = byKey.get(`${item.product_id}:${item.unit_code}`);
    if (!match || !(match.factor > 0)) {
      return {
        ok: false,
        error: `"${item.product_name}" is no longer sold by the ${item.unit_code}. Remove it from the sale and add it again.`,
      };
    }
    units.push({
      code: item.unit_code,
      name: match.name,
      factor: match.factor,
      price: match.price,
    });
  }

  return { ok: true, units };
}

async function sendOrderReceiptEmail(args: {
  orderId: string;
  orgId: string;
  customerId: string;
  branchId: string;
  currency: string;
  /** unit_name resolved server-side, so the receipt says "2 Box × 40.00"
      rather than a bare quantity a customer can't reconcile. */
  items: (CheckoutItem & { unit_name: string | null })[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  payments: CheckoutPayment[];
}): Promise<void> {
  try {
    const supabase = await createClient();
    const [{ data: customer }, { data: org }, { data: branch }] =
      await Promise.all([
        supabase
          .from("customers")
          .select("name, email")
          .eq("id", args.customerId)
          .maybeSingle(),
        supabase
          .from("organisations")
          .select("name, settings")
          .eq("id", args.orgId)
          .maybeSingle(),
        supabase
          .from("branches")
          .select("name")
          .eq("id", args.branchId)
          .maybeSingle(),
      ]);

    if (!customer?.email) return;

    const orderRef = `#${args.orderId.slice(0, 8).toUpperCase()}`;
    const orderedAt = new Date().toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    await sendEmail({
      to: customer.email,
      subject: `Receipt from ${org?.name ?? "your purchase"} (${orderRef})`,
      template: OrderReceiptEmail({
        customerName: customer.name ?? "there",
        businessName: org?.name ?? "Your shop",
        logoUrl: receiptLogoUrl(org?.settings),
        orderRef,
        orderedAt,
        currency: args.currency,
        items: args.items.map((i) => ({
          name: i.product_name,
          quantity: i.quantity,
          unit_price: i.unit_price,
          total: i.total_amount,
          unit_name: i.unit_name,
        })),
        subtotal: args.subtotal,
        discount: args.discount,
        tax: args.tax,
        total: args.total,
        payments: args.payments.map((p) => {
          const tendered = p.provider_data?.tendered;
          const changeDue = p.provider_data?.change_due;
          return {
            method: p.method,
            amount: p.amount,
            tendered: typeof tendered === "number" ? tendered : undefined,
            change_due: typeof changeDue === "number" ? changeDue : undefined,
          };
        }),
        branchName: branch?.name ?? undefined,
      }),
      tags: [
        { name: "category", value: "transactional" },
        { name: "type", value: "order_receipt" },
        { name: "order_id", value: args.orderId },
      ],
    });
  } catch (e) {
    console.error("[processCheckout] receipt email failed:", e);
  }
}
