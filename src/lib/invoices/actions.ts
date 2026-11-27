"use server";

import { createClient } from "@/lib/supabase/server";
import { consumeQuota } from "@/lib/capabilities/enforce";
import { QuotaExceededError } from "@/lib/capabilities/types";
import { sendEmail } from "@/lib/email/send";
import { InvoiceEmail } from "@/lib/email/templates/invoice";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { resolveInvoiceTemplate } from "@/lib/invoices/template";
import type {
  InvoiceRecurringInterval,
  InvoiceStatus,
  OrgSettings,
  PaymentMethod,
} from "@/types/database";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

// ─── Inputs ──────────────────────────────────────────────────────────────────

export type InvoiceLineInput = {
  product_id?: string | null;
  variant_id?: string | null;
  name: string;
  description?: string;
  quantity: number;
  unit_price: number;
  discount_amount?: number;
  tax_rate?: number;
};

export type InvoiceInput = {
  /** Set when editing; absent for create. */
  id?: string;
  branch_id?: string | null;
  customer_id?: string | null;
  /** Snapshotted contact info — pre-filled from the customer if provided. */
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  customer_address?: string;
  status?: InvoiceStatus;
  issue_date?: string;
  due_date?: string | null;
  currency?: string;
  /** Invoice-level discount applied after line totals. */
  discount_amount?: number;
  notes?: string;
  terms?: string;
  footer?: string;
  source_order_id?: string | null;
  is_recurring?: boolean;
  recurring_interval?: InvoiceRecurringInterval | null;
  next_run_at?: string | null;
  items: InvoiceLineInput[];
};

export type InvoiceActionResult =
  | { ok: true; invoice_id: string; invoice_number: string }
  | { ok: false; error: string };

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Derive line totals + invoice subtotal/tax/total from raw inputs. */
function calculateTotals(
  items: InvoiceLineInput[],
  invoiceDiscount: number
) {
  let subtotal = 0;
  let totalTax = 0;
  const enriched = items.map((it, idx) => {
    const lineSubtotal = it.unit_price * it.quantity;
    const discount = it.discount_amount ?? 0;
    const taxable = Math.max(0, lineSubtotal - discount);
    const taxRate = it.tax_rate ?? 0;
    const taxAmount = taxable * taxRate;
    const total = taxable + taxAmount;
    subtotal += lineSubtotal;
    totalTax += taxAmount;
    return {
      product_id: it.product_id ?? null,
      variant_id: it.variant_id ?? null,
      name: it.name.trim(),
      description: it.description?.trim() || null,
      quantity: it.quantity,
      unit_price: it.unit_price,
      discount_amount: discount,
      tax_rate: taxRate,
      tax_amount: taxAmount,
      total_amount: total,
      position: idx,
    };
  });
  const grandTotal = Math.max(
    0,
    subtotal - invoiceDiscount + totalTax
  );
  return { enriched, subtotal, totalTax, grandTotal };
}

async function callerOrgId(supabase: Awaited<ReturnType<typeof createClient>>) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, orgId: null as string | null };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .maybeSingle();
  return {
    user,
    orgId: (profile?.org_id as string | undefined) ?? null,
  };
}

// ─── Create / Update ─────────────────────────────────────────────────────────

/**
 * Create or update an invoice. The line-item set is replaced wholesale on
 * update so the operation stays idempotent — we don't try to diff add/remove
 * client-side. Existing payments stay attached and the new totals are
 * recomputed from the new lines.
 */
export async function upsertInvoiceAction(
  input: InvoiceInput
): Promise<InvoiceActionResult> {
  if (!input.items.length) {
    return { ok: false, error: "Add at least one line item" };
  }
  for (const it of input.items) {
    if (!it.name.trim()) {
      return { ok: false, error: "Every line item needs a name" };
    }
    if (!Number.isFinite(it.quantity) || it.quantity <= 0) {
      return { ok: false, error: `Line "${it.name}" needs quantity > 0` };
    }
    if (!Number.isFinite(it.unit_price) || it.unit_price < 0) {
      return { ok: false, error: `Line "${it.name}" needs a unit price ≥ 0` };
    }
  }

  const supabase = await createClient();
  const { user, orgId } = await callerOrgId(supabase);
  if (!user || !orgId) return { ok: false, error: "Not authenticated" };

  const invoiceDiscount = input.discount_amount ?? 0;
  const { enriched, subtotal, totalTax, grandTotal } = calculateTotals(
    input.items,
    invoiceDiscount
  );

  // Snapshot customer contact info when a customer is attached.
  let snapshot: {
    customer_name: string | null;
    customer_email: string | null;
    customer_phone: string | null;
    customer_address: string | null;
  } = {
    customer_name: input.customer_name?.trim() || null,
    customer_email: input.customer_email?.trim() || null,
    customer_phone: input.customer_phone?.trim() || null,
    customer_address: input.customer_address?.trim() || null,
  };

  if (input.customer_id) {
    const { data: cust } = await supabase
      .from("customers")
      .select("name, email, phone, address")
      .eq("id", input.customer_id)
      .maybeSingle();
    if (cust) {
      snapshot = {
        customer_name: snapshot.customer_name ?? cust.name ?? null,
        customer_email: snapshot.customer_email ?? cust.email ?? null,
        customer_phone: snapshot.customer_phone ?? cust.phone ?? null,
        customer_address: snapshot.customer_address ?? cust.address ?? null,
      };
    }
  }

  const isUpdate = !!input.id;

  // Capability gate (new invoices only): consume one slot from
  // `invoices.monthly`. This is a *rolling* monthly quota — it resets on
  // the org's billing-anchor day, not the calendar month — so we use
  // consumeQuota (atomic counter) rather than checkLifetimeQuota. The
  // SQL function rolls back its increment on overage via a raised
  // exception, so the invoice never gets a number wasted.
  if (!isUpdate) {
    try {
      await consumeQuota("invoices.monthly");
    } catch (e) {
      if (e instanceof QuotaExceededError) {
        const limit = e.limit ?? 0;
        return {
          ok: false,
          error:
            limit > 0
              ? `You've used your ${limit} invoices for this billing cycle. Upgrade to send more.`
              : "Your plan doesn't include invoice creation. Upgrade to enable.",
        };
      }
      throw e;
    }
  }

  // For new invoices, allocate a number atomically through the RPC. Updating
  // an existing one keeps its number to preserve external references.
  let invoiceNumber: string;
  if (!isUpdate) {
    const { data, error } = await supabase.rpc("next_invoice_number");
    if (error || !data) {
      return {
        ok: false,
        error: friendlyErrorMessage(error, "Could not allocate invoice number"),
      };
    }
    invoiceNumber = data as string;
  } else {
    const { data: existing } = await supabase
      .from("invoices")
      .select("invoice_number, status")
      .eq("id", input.id!)
      .single();
    if (!existing) return { ok: false, error: "Invoice not found" };
    if (existing.status === "paid" || existing.status === "cancelled") {
      return {
        ok: false,
        error: `Cannot edit a ${existing.status} invoice`,
      };
    }
    invoiceNumber = existing.invoice_number;
  }

  const payload = {
    org_id: orgId,
    branch_id: input.branch_id ?? null,
    customer_id: input.customer_id ?? null,
    invoice_number: invoiceNumber,
    status: input.status ?? "draft",
    issue_date: input.issue_date ?? new Date().toISOString().slice(0, 10),
    due_date: input.due_date ?? null,
    customer_name: snapshot.customer_name,
    customer_email: snapshot.customer_email,
    customer_phone: snapshot.customer_phone,
    customer_address: snapshot.customer_address,
    currency: input.currency ?? "GHS",
    subtotal,
    discount_amount: invoiceDiscount,
    tax_amount: totalTax,
    total_amount: grandTotal,
    notes: input.notes?.trim() || null,
    terms: input.terms?.trim() || null,
    footer: input.footer?.trim() || null,
    source_order_id: input.source_order_id ?? null,
    is_recurring: input.is_recurring ?? false,
    recurring_interval: input.recurring_interval ?? null,
    next_run_at: input.next_run_at ?? null,
    created_by: user.id,
  };

  let invoiceId: string;
  if (isUpdate) {
    invoiceId = input.id!;
    const { error } = await supabase
      .from("invoices")
      .update(payload)
      .eq("id", invoiceId);
    if (error) return { ok: false, error: friendlyErrorMessage(error) };

    // Wipe and re-insert lines.
    const { error: delErr } = await supabase
      .from("invoice_items")
      .delete()
      .eq("invoice_id", invoiceId);
    if (delErr) return { ok: false, error: friendlyErrorMessage(delErr) };
  } else {
    const { data, error } = await supabase
      .from("invoices")
      .insert(payload)
      .select("id")
      .single();
    if (error || !data) {
      return {
        ok: false,
        error: friendlyErrorMessage(
          error,
          "Couldn't save the invoice. Please try again."
        ),
      };
    }
    invoiceId = data.id;
  }

  // Insert lines in one batch.
  const { error: itemsErr } = await supabase
    .from("invoice_items")
    .insert(enriched.map((e) => ({ invoice_id: invoiceId, ...e })));
  if (itemsErr) return { ok: false, error: friendlyErrorMessage(itemsErr) };

  return { ok: true, invoice_id: invoiceId, invoice_number: invoiceNumber };
}

// ─── Status transitions ──────────────────────────────────────────────────────

export async function setInvoiceStatusAction(
  invoiceId: string,
  status: InvoiceStatus
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { user } = await callerOrgId(supabase);
  if (!user) return { ok: false, error: "Not authenticated" };

  const updates: Record<string, unknown> = { status };
  if (status === "sent") {
    updates.sent_at = new Date().toISOString();
  }
  if (status === "cancelled") {
    updates.cancelled_at = new Date().toISOString();
    updates.cancelled_by = user.id;
  }

  const { error } = await supabase
    .from("invoices")
    .update(updates)
    .eq("id", invoiceId);
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  // When the admin marks an invoice as "sent", deliver a branded email to
  // the customer with a snapshot of the invoice. Fire-and-forget — the
  // status change must succeed even if the email fails.
  if (status === "sent") {
    void sendInvoiceEmail(supabase, invoiceId);
  }

  return { ok: true };
}

async function sendInvoiceEmail(
  supabase: SupabaseServerClient,
  invoiceId: string
): Promise<void> {
  try {
    const { data: invoice } = await supabase
      .from("invoices")
      .select("id, org_id, invoice_number, issue_date, due_date, currency, subtotal, discount_amount, tax_amount, total_amount, balance_amount, notes, customer_id, customer_name, customer_email")
      .eq("id", invoiceId)
      .maybeSingle();

    if (!invoice) return;

    const email = invoice.customer_email as string | null;
    if (!email) return;

    const [{ data: lines }, { data: org }] = await Promise.all([
      supabase
        .from("invoice_items")
        .select("name, description, quantity, unit_price, total_amount")
        .eq("invoice_id", invoiceId)
        .order("position", { ascending: true }),
      supabase
        .from("organisations")
        .select("name, settings")
        .eq("id", invoice.org_id)
        .maybeSingle(),
    ]);
    // The same design the printed invoice uses: logo, colour, details.
    const design = resolveInvoiceTemplate(
      org ? { name: org.name as string, settings: org.settings as OrgSettings } : null
    );

    const fmtDate = (iso: string | null) =>
      iso
        ? new Date(iso).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })
        : null;

    await sendEmail({
      to: email,
      subject: `Invoice ${invoice.invoice_number} from ${
        org?.name ?? "your supplier"
      }`,
      template: InvoiceEmail({
        customerName: (invoice.customer_name as string | null) ?? "there",
        businessName: design.businessName,
        invoiceNumber: invoice.invoice_number as string,
        issueDate:
          fmtDate(invoice.issue_date as string | null) ?? "today",
        dueDate: fmtDate(invoice.due_date as string | null),
        currency: (invoice.currency as string | null) ?? "GHS",
        lines: (lines ?? []).map((l) => ({
          description: (l.description as string | null) ?? (l.name as string),
          quantity: Number(l.quantity),
          unit_price: Number(l.unit_price),
          total: Number(l.total_amount),
        })),
        subtotal: Number(invoice.subtotal),
        discount: Number(invoice.discount_amount),
        tax: Number(invoice.tax_amount),
        total: Number(invoice.total_amount),
        amountDue: Number(invoice.balance_amount),
        notes: invoice.notes as string | null,
        accentColor: design.primary_color,
        onAccent: design.onAccent,
        logoUrl: design.logo_url,
        contactLine:
          [design.business_phone, design.business_email, design.business_website]
            .filter(Boolean)
            .join(" · ") || null,
        bankDetails: design.bank_details || null,
        showPoweredBy: design.show_powered_by,
      }),
      tags: [
        { name: "category", value: "transactional" },
        { name: "type", value: "invoice" },
        { name: "invoice_id", value: invoiceId },
      ],
    });
  } catch (e) {
    console.error("[setInvoiceStatusAction] invoice email failed:", e);
  }
}

// ─── Record payment (delegates to the SQL RPC) ───────────────────────────────

export type RecordInvoicePaymentInput = {
  invoice_id: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  paid_at?: string;
  notes?: string;
};

export async function recordInvoicePaymentAction(
  input: RecordInvoicePaymentInput
): Promise<
  | {
      ok: true;
      paid_amount: number;
      balance_amount: number;
      status: InvoiceStatus;
    }
  | { ok: false; error: string }
> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_invoice_payment", {
    p_invoice_id: input.invoice_id,
    p_amount: input.amount,
    p_method: input.method,
    p_reference: input.reference ?? null,
    p_paid_at: input.paid_at ?? null,
    p_notes: input.notes ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as {
    paid_amount: number;
    balance_amount: number;
    status: InvoiceStatus;
  };
  return { ok: true, ...result };
}

// ─── Duplication ─────────────────────────────────────────────────────────────

/**
 * Clone an existing invoice into a fresh draft with a new number. Useful
 * for repeat-customer invoicing or recovering after a cancellation.
 */
export async function duplicateInvoiceAction(
  invoiceId: string
): Promise<InvoiceActionResult> {
  const supabase = await createClient();
  const { user, orgId } = await callerOrgId(supabase);
  if (!user || !orgId) return { ok: false, error: "Not authenticated" };

  const { data: src, error: srcErr } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", invoiceId)
    .single();
  if (srcErr || !src) return { ok: false, error: "Invoice not found" };

  const { data: items, error: itemsErr } = await supabase
    .from("invoice_items")
    .select("*")
    .eq("invoice_id", invoiceId)
    .order("position");
  if (itemsErr) return { ok: false, error: friendlyErrorMessage(itemsErr) };

  const { data: numberData, error: numErr } = await supabase.rpc(
    "next_invoice_number"
  );
  if (numErr || !numberData) {
    return {
      ok: false,
      error: friendlyErrorMessage(numErr, "Could not allocate invoice number"),
    };
  }

  const { data: newInv, error: insErr } = await supabase
    .from("invoices")
    .insert({
      org_id: orgId,
      branch_id: src.branch_id,
      customer_id: src.customer_id,
      invoice_number: numberData as string,
      status: "draft",
      issue_date: new Date().toISOString().slice(0, 10),
      due_date: null,
      customer_name: src.customer_name,
      customer_email: src.customer_email,
      customer_phone: src.customer_phone,
      customer_address: src.customer_address,
      currency: src.currency,
      subtotal: src.subtotal,
      discount_amount: src.discount_amount,
      tax_amount: src.tax_amount,
      total_amount: src.total_amount,
      notes: src.notes,
      terms: src.terms,
      footer: src.footer,
      parent_invoice_id: invoiceId,
      created_by: user.id,
    })
    .select("id, invoice_number")
    .single();

  if (insErr || !newInv) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        insErr,
        "Couldn't duplicate the invoice. Please try again."
      ),
    };
  }

  if (items && items.length) {
    const { error: lineErr } = await supabase.from("invoice_items").insert(
      items.map((it) => ({
        invoice_id: newInv.id,
        product_id: it.product_id,
        variant_id: it.variant_id,
        name: it.name,
        description: it.description,
        quantity: it.quantity,
        unit_price: it.unit_price,
        discount_amount: it.discount_amount,
        tax_rate: it.tax_rate,
        tax_amount: it.tax_amount,
        total_amount: it.total_amount,
        position: it.position,
      }))
    );
    if (lineErr) return { ok: false, error: friendlyErrorMessage(lineErr) };
  }

  return {
    ok: true,
    invoice_id: newInv.id,
    invoice_number: newInv.invoice_number,
  };
}

// ─── Quotation → Invoice ────────────────────────────────────────────────────

/** Promote a quotation/estimate to a real invoice. Status flips to 'sent'. */
export async function convertQuotationAction(
  invoiceId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: src, error: srcErr } = await supabase
    .from("invoices")
    .select("status")
    .eq("id", invoiceId)
    .single();
  if (srcErr || !src) return { ok: false, error: "Invoice not found" };
  if (src.status !== "quotation") {
    return { ok: false, error: "Only quotations can be converted" };
  }
  const { error } = await supabase
    .from("invoices")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", invoiceId);
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true };
}

// ─── Order → Invoice ────────────────────────────────────────────────────────

/**
 * Create a paid invoice from a completed POS order. The order's payments
 * are folded in so the new invoice opens at status 'paid' (or 'partial' if
 * the order itself was only partially paid). Use case: a retail customer
 * later asks for an official invoice for accounting.
 */
export async function convertOrderToInvoiceAction(
  orderId: string,
  opts?: { mark_status?: InvoiceStatus }
): Promise<InvoiceActionResult> {
  const supabase = await createClient();
  const { user, orgId } = await callerOrgId(supabase);
  if (!user || !orgId) return { ok: false, error: "Not authenticated" };

  const { data: order, error: orderErr } = await supabase
    .from("orders")
    .select(
      "*, order_items(*), payments(*), customers(name, email, phone, address)"
    )
    .eq("id", orderId)
    .single();
  if (orderErr || !order) return { ok: false, error: "Order not found" };

  // Idempotency: refuse to issue a second invoice for the same order.
  const { data: existing } = await supabase
    .from("invoices")
    .select("id, invoice_number")
    .eq("source_order_id", orderId)
    .maybeSingle();
  if (existing) {
    return {
      ok: true,
      invoice_id: existing.id,
      invoice_number: existing.invoice_number,
    };
  }

  const { data: numberData, error: numErr } = await supabase.rpc(
    "next_invoice_number"
  );
  if (numErr || !numberData) {
    return {
      ok: false,
      error: friendlyErrorMessage(numErr, "Could not allocate invoice number"),
    };
  }

  const totalPaid = (
    order.payments as { amount: number; status: string }[]
  ).reduce(
    (sum, p) => (p.status === "completed" && p.amount > 0 ? sum + p.amount : sum),
    0
  );

  // Determine status from payment coverage.
  const finalStatus: InvoiceStatus =
    opts?.mark_status ??
    (totalPaid >= order.total_amount - 0.005
      ? "paid"
      : totalPaid > 0
        ? "partial"
        : "sent");

  const { data: newInv, error: insErr } = await supabase
    .from("invoices")
    .insert({
      org_id: orgId,
      branch_id: order.branch_id,
      customer_id: order.customer_id,
      invoice_number: numberData as string,
      status: finalStatus,
      issue_date: new Date().toISOString().slice(0, 10),
      customer_name: order.customers?.name ?? null,
      customer_email: order.customers?.email ?? null,
      customer_phone: order.customers?.phone ?? null,
      customer_address: order.customers?.address ?? null,
      currency: order.currency,
      subtotal: order.subtotal,
      discount_amount: order.discount_amount,
      tax_amount: order.tax_amount,
      total_amount: order.total_amount,
      paid_amount: totalPaid,
      source_order_id: orderId,
      created_by: user.id,
      sent_at:
        finalStatus !== "draft" && finalStatus !== "quotation"
          ? new Date().toISOString()
          : null,
    })
    .select("id, invoice_number")
    .single();

  if (insErr || !newInv) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        insErr,
        "Couldn't create the invoice. Please try again."
      ),
    };
  }

  // Mirror the line items.
  type OrderItem = {
    product_id: string;
    variant_id: string | null;
    product_name: string;
    quantity: number;
    unit_price: number;
    discount_amount: number;
    tax_amount: number;
    total_amount: number;
  };

  const items = order.order_items as OrderItem[];
  if (items.length) {
    const { error: lineErr } = await supabase.from("invoice_items").insert(
      items.map((it, idx) => ({
        invoice_id: newInv.id,
        product_id: it.product_id,
        variant_id: it.variant_id,
        name: it.product_name,
        quantity: it.quantity,
        unit_price: it.unit_price,
        discount_amount: it.discount_amount,
        tax_rate:
          it.quantity * it.unit_price - it.discount_amount > 0
            ? it.tax_amount /
              Math.max(1, it.quantity * it.unit_price - it.discount_amount)
            : 0,
        tax_amount: it.tax_amount,
        total_amount: it.total_amount,
        position: idx,
      }))
    );
    if (lineErr) return { ok: false, error: friendlyErrorMessage(lineErr) };
  }

  // Mirror the order's payments into invoice_payments so the breakdown lines
  // up. This keeps the audit trail unified and makes re-statements possible.
  const completedPayments = (
    order.payments as {
      amount: number;
      status: string;
      method: PaymentMethod;
      provider_ref: string | null;
      created_at: string;
    }[]
  ).filter((p) => p.status === "completed" && p.amount > 0);

  if (completedPayments.length) {
    await supabase.from("invoice_payments").insert(
      completedPayments.map((p) => ({
        invoice_id: newInv.id,
        org_id: orgId,
        amount: p.amount,
        method: p.method,
        reference: p.provider_ref,
        paid_at: p.created_at,
        recorded_by: user.id,
        notes: "Imported from POS sale",
      }))
    );
  }

  return {
    ok: true,
    invoice_id: newInv.id,
    invoice_number: newInv.invoice_number,
  };
}

// ─── Recurring ───────────────────────────────────────────────────────────────

function nextRunDate(
  base: Date,
  interval: InvoiceRecurringInterval
): Date {
  const d = new Date(base);
  switch (interval) {
    case "weekly":
      d.setDate(d.getDate() + 7);
      break;
    case "biweekly":
      d.setDate(d.getDate() + 14);
      break;
    case "monthly":
      d.setMonth(d.getMonth() + 1);
      break;
    case "quarterly":
      d.setMonth(d.getMonth() + 3);
      break;
    case "yearly":
      d.setFullYear(d.getFullYear() + 1);
      break;
  }
  return d;
}

/**
 * Spawn the next child invoice from a recurring template. Manual trigger for
 * now — a future cron job will pick up rows where next_run_at <= now().
 */
export async function generateRecurringChildAction(
  templateInvoiceId: string
): Promise<InvoiceActionResult> {
  const supabase = await createClient();
  const { user, orgId } = await callerOrgId(supabase);
  if (!user || !orgId) return { ok: false, error: "Not authenticated" };

  const { data: src, error: srcErr } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", templateInvoiceId)
    .single();
  if (srcErr || !src) return { ok: false, error: "Invoice not found" };
  if (!src.is_recurring || !src.recurring_interval) {
    return { ok: false, error: "This invoice is not on a recurring schedule" };
  }

  const { data: items } = await supabase
    .from("invoice_items")
    .select("*")
    .eq("invoice_id", templateInvoiceId)
    .order("position");

  const { data: numberData, error: numErr } = await supabase.rpc(
    "next_invoice_number"
  );
  if (numErr || !numberData) {
    return {
      ok: false,
      error: friendlyErrorMessage(numErr, "Could not allocate invoice number"),
    };
  }

  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  const nextDue = src.due_date
    ? new Date(src.issue_date).getTime() <= new Date(src.due_date).getTime()
      ? new Date(
          today.getTime() +
            (new Date(src.due_date).getTime() -
              new Date(src.issue_date).getTime())
        )
      : null
    : null;

  const { data: child, error: insErr } = await supabase
    .from("invoices")
    .insert({
      org_id: orgId,
      branch_id: src.branch_id,
      customer_id: src.customer_id,
      invoice_number: numberData as string,
      status: "sent",
      issue_date: todayStr,
      due_date: nextDue ? nextDue.toISOString().slice(0, 10) : null,
      customer_name: src.customer_name,
      customer_email: src.customer_email,
      customer_phone: src.customer_phone,
      customer_address: src.customer_address,
      currency: src.currency,
      subtotal: src.subtotal,
      discount_amount: src.discount_amount,
      tax_amount: src.tax_amount,
      total_amount: src.total_amount,
      notes: src.notes,
      terms: src.terms,
      footer: src.footer,
      parent_invoice_id: templateInvoiceId,
      created_by: user.id,
      sent_at: new Date().toISOString(),
    })
    .select("id, invoice_number")
    .single();
  if (insErr || !child) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        insErr,
        "Couldn't create the next recurring invoice. Please try again."
      ),
    };
  }

  if (items && items.length) {
    await supabase.from("invoice_items").insert(
      items.map((it) => ({
        invoice_id: child.id,
        product_id: it.product_id,
        variant_id: it.variant_id,
        name: it.name,
        description: it.description,
        quantity: it.quantity,
        unit_price: it.unit_price,
        discount_amount: it.discount_amount,
        tax_rate: it.tax_rate,
        tax_amount: it.tax_amount,
        total_amount: it.total_amount,
        position: it.position,
      }))
    );
  }

  // Roll the schedule forward on the template.
  await supabase
    .from("invoices")
    .update({
      next_run_at: nextRunDate(
        new Date(src.next_run_at ?? today),
        src.recurring_interval as InvoiceRecurringInterval
      ).toISOString(),
    })
    .eq("id", templateInvoiceId);

  return {
    ok: true,
    invoice_id: child.id,
    invoice_number: child.invoice_number,
  };
}

// ─── Mark overdue (manual sweep) ─────────────────────────────────────────────

export async function markOverdueInvoicesAction(): Promise<
  { ok: true; updated: number } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_overdue_invoices");
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, updated: (data as number) ?? 0 };
}
