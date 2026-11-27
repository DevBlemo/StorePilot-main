"use server";

import { createClient } from "@/lib/supabase/server";
import { loadGuardedSession } from "@/lib/auth/guard";
import { sendEmail } from "@/lib/email/send";
import { OrderReceiptEmail } from "@/lib/email/templates/order-receipt";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { receiptLogoUrl } from "@/lib/receipts/logo";
import { sendWhatsAppDocument } from "@/lib/whatsapp/cloud";

/**
 * Emailing a receipt for an order that already exists.
 * ─────────────────────────────────────────────────────────────────────────────
 * `processCheckout` already emails a receipt at the moment of sale, but only
 * when the sale was attached to a customer who had an address on file. That
 * leaves the two cases this action exists for: the walk-in who gives their
 * address at the counter, and the customer who asks for it again a week later.
 *
 * Everything is re-read from the order rather than accepted from the client.
 * The email is a record of what was sold; a caller that could post its own
 * figures could email a customer a receipt that never happened.
 *
 * RLS scopes the order read to the caller's tenant, so an order id from
 * another organisation simply doesn't resolve.
 */

export type SendReceiptEmailResult =
  | { ok: true }
  | { ok: false; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Unwrap a PostgREST to-one embed, which arrives as an array or an object. */
function one<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null;
  return (value as T | null) ?? null;
}

export async function sendReceiptEmailAction(input: {
  order_id: string;
  email: string;
}): Promise<SendReceiptEmailResult> {
  const email = (input.email ?? "").trim();
  if (!EMAIL_RE.test(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }

  const ctx = await loadGuardedSession();
  if (!ctx.user) return { ok: false, error: "Not authenticated" };
  // Deliberately not gated on a specific permission. Handing a customer their
  // own receipt is the least privileged thing anyone does at a till — a
  // default cashier has only `accept_payments`, and gating this behind
  // `view_receipts` would lock the person who just made the sale out of
  // sending it. Tenant isolation is enforced below by RLS.
  if (!ctx.permissions.pos_enabled && !ctx.permissions.back_office_enabled) {
    return { ok: false, error: "You don't have permission to send receipts." };
  }

  const supabase = await createClient();

  const { data: order, error } = await supabase
    .from("orders")
    .select(
      `id, org_id, branch_id, currency, subtotal, discount_amount, tax_amount,
       total_amount, created_at, status,
       order_items (product_name, quantity, unit_price, total_amount, unit_name),
       payments (method, amount, provider_data),
       customers (name),
       branches (name)`
    )
    .eq("id", input.order_id)
    .maybeSingle();

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  if (!order) return { ok: false, error: "That sale could not be found." };

  const { data: org } = await supabase
    .from("organisations")
    .select("name, settings")
    .eq("id", order.org_id as string)
    .maybeSingle();

  type Item = {
    product_name: string;
    quantity: number;
    unit_price: number;
    total_amount: number;
    unit_name: string | null;
  };
  type Payment = {
    method: string;
    amount: number;
    provider_data: Record<string, unknown> | null;
  };

  const items = (order.order_items ?? []) as Item[];
  const payments = (order.payments ?? []) as Payment[];
  // PostgREST types a to-one embed as an array; unwrap either shape rather
  // than casting past it.
  const customer = one<{ name: string }>(order.customers);
  const branch = one<{ name: string }>(order.branches);

  const orderRef = `#${String(order.id).slice(0, 8).toUpperCase()}`;
  const orderedAt = new Date(order.created_at as string).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const result = await sendEmail({
    to: email,
    subject: `Receipt from ${org?.name ?? "your purchase"} (${orderRef})`,
    template: OrderReceiptEmail({
      customerName: customer?.name ?? "there",
      businessName: (org?.name as string | undefined) ?? "Your shop",
      logoUrl: receiptLogoUrl(org?.settings),
      orderRef,
      orderedAt,
      currency: order.currency as string,
      items: items.map((i) => ({
        name: i.product_name,
        quantity: Number(i.quantity),
        unit_price: Number(i.unit_price),
        total: Number(i.total_amount),
        unit_name: i.unit_name,
      })),
      subtotal: Number(order.subtotal),
      discount: Number(order.discount_amount),
      tax: Number(order.tax_amount),
      total: Number(order.total_amount),
      payments: payments.map((p) => {
        const pd = (p.provider_data ?? {}) as Record<string, unknown>;
        return {
          method: p.method as never,
          amount: Number(p.amount),
          tendered: typeof pd.tendered === "number" ? pd.tendered : undefined,
          change_due:
            typeof pd.change_due === "number" ? pd.change_due : undefined,
        };
      }),
      branchName: branch?.name ?? undefined,
    }),
    tags: [
      { name: "category", value: "transactional" },
      { name: "type", value: "order_receipt_resend" },
      { name: "order_id", value: String(order.id) },
    ],
  });

  if (!result.ok) return { ok: false, error: result.error };

  // Best-effort trail of who sent a customer their receipt and where it went.
  // A logging failure must never present as a failed send — the email has
  // already left.
  void supabase
    .from("audit_logs")
    .insert({
      org_id: order.org_id as string,
      user_id: ctx.effectiveUserId ?? ctx.user.id,
      action: "receipt_sent",
      entity_type: "order",
      entity_id: String(order.id),
      new_values: { channel: "email", to: email, sent_at: new Date().toISOString() },
    })
    .then(({ error: auditError }) => {
      if (auditError) console.error("[receipts] audit failed:", auditError);
    });

  return { ok: true };
}

/* ── PDF straight to the customer's WhatsApp ──────────────────────────── */

export type SendReceiptWhatsAppResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Send the receipt PDF to a WhatsApp number from the shop's WhatsApp Business
 * number. The customer gets the file in their chat; the cashier never leaves
 * the till.
 *
 * The PDF arrives already rendered rather than being rebuilt server-side, so
 * the customer's copy is byte-identical to the one the cashier could print.
 * The order is still re-read: it confirms the caller may send this sale, and
 * the figures in the message text come from the database, not the client.
 */
export async function sendReceiptWhatsAppAction(input: {
  order_id: string;
  /** International number, digits only, e.g. 233244123456. */
  phone: string;
  /** Base64 PDF bytes. */
  pdf: string;
  filename: string;
}): Promise<SendReceiptWhatsAppResult> {
  const phone = (input.phone ?? "").replace(/\D/g, "");
  if (phone.length < 8 || phone.length > 15) {
    return { ok: false, error: "Enter the customer's full WhatsApp number." };
  }

  const ctx = await loadGuardedSession();
  if (!ctx.user) return { ok: false, error: "Not authenticated" };
  // Same rule as email: anyone at the till may hand a customer their receipt.
  if (!ctx.permissions.pos_enabled && !ctx.permissions.back_office_enabled) {
    return { ok: false, error: "You don't have permission to send receipts." };
  }

  const supabase = await createClient();

  // RLS scopes this to the caller's tenant, so an order id from another
  // organisation simply doesn't resolve.
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("id, org_id, currency, total_amount")
    .eq("id", input.order_id)
    .maybeSingle();

  if (orderError) return { ok: false, error: friendlyErrorMessage(orderError) };
  if (!order) return { ok: false, error: "That sale couldn't be found." };

  let bytes: Buffer;
  try {
    bytes = Buffer.from(input.pdf, "base64");
  } catch {
    return { ok: false, error: "That receipt couldn't be prepared." };
  }
  // A receipt is a few KB; WhatsApp's own document ceiling is far above this.
  if (bytes.length === 0 || bytes.length > 2_000_000 || bytes.subarray(0, 5).toString() !== "%PDF-") {
    return { ok: false, error: "That receipt couldn't be prepared." };
  }

  const { data: org } = await supabase
    .from("organisations")
    .select("name")
    .eq("id", order.org_id as string)
    .maybeSingle();

  const orderRef = `#${String(order.id).slice(0, 8).toUpperCase()}`;
  const total = `${order.currency as string} ${Number(order.total_amount).toFixed(2)}`;
  // Only the file name is taken from the client, and only its safe characters.
  const filename =
    (input.filename ?? "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 80) ||
    `Receipt-${orderRef.slice(1)}.pdf`;

  // Body {{1}} shop name, {{2}} receipt number, {{3}} total — the order the
  // template in docs/whatsapp-receipts.md expects.
  const result = await sendWhatsAppDocument({
    to: phone,
    pdf: bytes,
    filename: filename.endsWith(".pdf") ? filename : `${filename}.pdf`,
    bodyParams: [(org?.name as string | undefined) ?? "our shop", orderRef, total],
  });

  if (!result.ok) return { ok: false, error: result.error };

  // Best-effort trail; a logging failure must never present as a failed send.
  void supabase
    .from("audit_logs")
    .insert({
      org_id: order.org_id as string,
      user_id: ctx.effectiveUserId ?? ctx.user.id,
      action: "receipt_sent",
      entity_type: "order",
      entity_id: String(order.id),
      new_values: {
        channel: "whatsapp",
        to: phone,
        message_id: result.messageId,
        sent_at: new Date().toISOString(),
      },
    })
    .then(({ error: auditError }) => {
      if (auditError) console.error("[receipts] audit failed:", auditError);
    });

  return { ok: true };
}
