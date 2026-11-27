"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { loadGuardedSession } from "@/lib/auth/guard";
import { processCheckout } from "@/lib/checkout/actions";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { PaymentMethod } from "@/types/database";

/**
 * Manual sale entry.
 *
 * A newly onboarded org has no employees, so nobody has a PIN, so nobody can
 * get past the pinpad at /terminal — which means it cannot record a single
 * sale until it has hired and configured staff. This action is the way in:
 * an owner or manager enters the sale from the Sales module instead.
 *
 * It deliberately does NOT write orders itself. Everything goes through
 * `processCheckout`, the same function the till calls, so a hand-entered
 * sale is the same row shape with the same items, payments, inventory
 * movements, loyalty accrual and receipt behaviour. There is no second
 * definition of "a sale" to keep in sync, and nothing downstream — reports,
 * analytics, revenue, stock — needs to know the difference.
 *
 * What this layer owns is everything the till gets for free and a form does
 * not: authorisation, server-side arithmetic, backdating limits, and an
 * audit row naming who typed it in.
 */

/** How far back a sale may be dated. Long enough to load a first month of
    history during onboarding, short enough that a typo can't rewrite a
    reporting period nobody is looking at any more. */
const MAX_BACKDATE_DAYS = 90;

/** Tolerance for a client clock running slightly ahead of the server. */
const FUTURE_SKEW_MS = 5 * 60 * 1000;

export type ManualSaleLine = {
  product_id: string;
  variant_id?: string | null;
  /** In the unit named by `unit_code`, or the product's base unit if absent. */
  quantity: number;
  /** Overrides the product's list price when set — a negotiated price. */
  unit_price?: number;
  /** Cash off this line, before tax. */
  discount_amount?: number;
  /** Pack this line was sold in (a `product_units.code`). Absent = base unit.
      Like the till, the form sends only the code; the factor and the list
      price are resolved from the catalogue below. */
  unit_code?: string | null;
};

export type ManualSaleInput = {
  branch_id: string;
  customer_id?: string | null;
  payment_method: PaymentMethod;
  /** ISO string. Defaults to now. Must be in the past, within the window. */
  occurred_at?: string;
  notes?: string;
  lines: ManualSaleLine[];
};

export type ManualSaleResult =
  | { ok: true; order_id: string; total: number; corrections: number }
  | { ok: false; error: string };

export async function recordManualSaleAction(
  input: ManualSaleInput
): Promise<ManualSaleResult> {
  // ── Authorisation ──
  // Three conditions rather than one permission flag, because no existing
  // permission means "may create a sale off the till" and inventing one
  // would leave every existing role without it until their custom_roles JSON
  // was migrated. The combination is exact:
  //   back_office_enabled  — cashiers work the till, not this form
  //   view_sales_reports   — the Sales module's own gate
  //   accept_payments      — authority to take money; excludes accountants,
  //                          who can read sales but must not create them
  const ctx = await loadGuardedSession();
  if (!ctx.user) return { ok: false, error: "Not authenticated" };
  if (
    !ctx.permissions.back_office_enabled ||
    !ctx.permissions.back_office.includes("view_sales_reports") ||
    !ctx.permissions.pos.includes("accept_payments")
  ) {
    return {
      ok: false,
      error: "You don't have permission to record sales.",
    };
  }

  const actorId = ctx.effectiveUserId ?? ctx.user.id;

  // ── Shape validation ──
  if (!input.branch_id) return { ok: false, error: "Pick a branch." };
  if (!input.lines || input.lines.length === 0) {
    return { ok: false, error: "Add at least one item to the sale." };
  }
  for (const line of input.lines) {
    if (!line.product_id) return { ok: false, error: "Every line needs a product." };
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      return { ok: false, error: "Quantities must be greater than zero." };
    }
    if (line.unit_price !== undefined && (!Number.isFinite(line.unit_price) || line.unit_price < 0)) {
      return { ok: false, error: "Prices can't be negative." };
    }
    if (line.discount_amount !== undefined && (!Number.isFinite(line.discount_amount) || line.discount_amount < 0)) {
      return { ok: false, error: "Discounts can't be negative." };
    }
  }

  // ── Backdating window ──
  let occurredAt: string | undefined;
  if (input.occurred_at) {
    const when = new Date(input.occurred_at);
    if (Number.isNaN(when.getTime())) {
      return { ok: false, error: "That date isn't valid." };
    }
    const now = Date.now();
    if (when.getTime() > now + FUTURE_SKEW_MS) {
      return { ok: false, error: "A sale can't be dated in the future." };
    }
    const oldest = now - MAX_BACKDATE_DAYS * 24 * 60 * 60 * 1000;
    if (when.getTime() < oldest) {
      return {
        ok: false,
        error: `Sales can only be backdated ${MAX_BACKDATE_DAYS} days.`,
      };
    }
    occurredAt = when.toISOString();
  }

  const supabase = await createClient();

  // ── Price the sale on the server ──
  // The form sends product ids and quantities; every figure that ends up in
  // revenue is derived here from the catalogue. A client that posts its own
  // totals can't inflate or discount its way past the books.
  const productIds = [...new Set(input.lines.map((l) => l.product_id))];
  const { data: products, error: prodError } = await supabase
    .from("products")
    .select("id, name, base_price, tax_rate, branch_id, is_active")
    .in("id", productIds);

  if (prodError) {
    return { ok: false, error: friendlyErrorMessage(prodError) };
  }

  const byId = new Map(
    (products ?? []).map((p) => [
      p.id,
      p as {
        id: string;
        name: string;
        base_price: number;
        tax_rate: number;
        branch_id: string | null;
        is_active: boolean;
      },
    ])
  );

  // Pack sizes for the same products, on the same principle as the pricing
  // above: the form names a pack, the server decides what it's worth and what
  // it costs the shelf. Only queried when a line actually names one.
  const packCodes = input.lines.filter((l) => !!l.unit_code);
  const packs = new Map<string, { name: string; factor: number; price: number | null }>();
  if (packCodes.length > 0) {
    const { data: unitRows, error: unitError } = await supabase
      .from("product_units")
      .select("product_id, code, name, factor, price")
      .eq("is_active", true)
      .in("product_id", [...new Set(packCodes.map((l) => l.product_id))]);
    if (unitError) {
      return { ok: false, error: friendlyErrorMessage(unitError) };
    }
    for (const row of (unitRows ?? []) as {
      product_id: string;
      code: string;
      name: string;
      factor: number;
      price: number | null;
    }[]) {
      packs.set(`${row.product_id}:${row.code}`, {
        name: row.name,
        factor: Number(row.factor),
        price: row.price === null ? null : Number(row.price),
      });
    }
  }

  const items = [];
  let subtotal = 0;
  let discountTotal = 0;
  let taxTotal = 0;

  for (const line of input.lines) {
    const product = byId.get(line.product_id);
    // RLS already scoped the read to this org, so a miss means the id was
    // never theirs to sell.
    if (!product) {
      return { ok: false, error: "One of those products no longer exists." };
    }
    if (!product.is_active) {
      return {
        ok: false,
        error: `"${product.name}" is archived and can't be sold.`,
      };
    }
    if (product.branch_id && product.branch_id !== input.branch_id) {
      return {
        ok: false,
        error: `"${product.name}" doesn't belong to the selected branch.`,
      };
    }

    const pack = line.unit_code
      ? packs.get(`${line.product_id}:${line.unit_code}`)
      : undefined;
    if (line.unit_code && !pack) {
      return {
        ok: false,
        error: `"${product.name}" isn't sold by the ${line.unit_code}.`,
      };
    }

    // List price for one of whatever unit this line is in: the pack's own
    // price when it has one, otherwise the base price times the pack size.
    // An explicit unit_price still wins — that's the negotiated-price case.
    const listPrice = pack
      ? pack.price ?? Number(product.base_price) * pack.factor
      : Number(product.base_price);
    const unitPrice = line.unit_price ?? listPrice;
    const gross = unitPrice * line.quantity;
    const discount = Math.min(line.discount_amount ?? 0, gross);
    const net = gross - discount;
    const tax = net * Number(product.tax_rate ?? 0);

    subtotal += gross;
    discountTotal += discount;
    taxTotal += tax;

    items.push({
      product_id: product.id,
      variant_id: line.variant_id ?? null,
      product_name: product.name,
      quantity: line.quantity,
      unit_price: unitPrice,
      discount_amount: discount,
      tax_amount: tax,
      total_amount: net + tax,
      // processCheckout re-resolves the factor from this code before it
      // touches stock; passing it through is all this layer needs to do.
      unit_code: line.unit_code ?? null,
    });
  }

  const total = subtotal - discountTotal + taxTotal;
  if (total <= 0) {
    return { ok: false, error: "The sale total has to be more than zero." };
  }

  // Currency follows the branch's org settings the same way the till does.
  const { data: orgRow } = await supabase
    .from("organisations")
    .select("settings")
    .eq("id", ctx.user.org_id)
    .maybeSingle();
  const currency =
    ((orgRow?.settings as { currency?: string } | null)?.currency) || "GHS";

  // ── Hand off to the one implementation of "a sale" ──
  const result = await processCheckout({
    branch_id: input.branch_id,
    cashier_id: actorId,
    customer_id: input.customer_id ?? null,
    currency,
    offline_id: crypto.randomUUID(),
    notes: input.notes,
    items,
    payments: [{ method: input.payment_method, amount: total }],
    subtotal,
    discount_amount: discountTotal,
    tax_amount: taxTotal,
    total_amount: total,
    manual: { occurred_at: occurredAt, allow_oversell: true },
  });

  if (!result.ok) return { ok: false, error: result.error };

  // ── Audit ──
  // Best-effort: the sale is already committed and a logging failure must
  // not present as a failed sale. Records both timestamps, so "sold
  // yesterday, entered today" stays visible.
  const corrections = result.corrections ?? 0;
  void supabase
    .from("audit_logs")
    .insert({
      org_id: ctx.user.org_id,
      user_id: actorId,
      action: "manual_sale_recorded",
      entity_type: "order",
      entity_id: result.order_id,
      new_values: {
        total,
        currency,
        line_count: items.length,
        payment_method: input.payment_method,
        branch_id: input.branch_id,
        occurred_at: occurredAt ?? null,
        backdated: Boolean(occurredAt),
        entered_at: new Date().toISOString(),
        stock_corrections: corrections,
      },
    })
    .then(({ error }) => {
      if (error) console.error("[sales] manual sale audit failed:", error);
    });

  revalidatePath("/orders");
  revalidatePath("/reports");
  revalidatePath("/inventory");

  // `corrections` is reported back so an oversell is something the user is
  // told about, not something that quietly happens to their inventory.
  return { ok: true, order_id: result.order_id, total, corrections };
}
