"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { loadGuardedSession } from "@/lib/auth/guard";
import { processCheckout } from "@/lib/checkout/actions";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { productNameKey } from "@/lib/products/identity";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { PaymentMethod } from "@/types/database";
import type { DraftSale } from "./build";
import { deterministicOfflineId } from "./dedupe";

/**
 * Bulk import of historical sales from a spreadsheet.
 *
 * Like `recordManualSaleAction`, this writes nothing itself: every sale goes
 * through `processCheckout`, so an imported sale is the same order, items and
 * payment rows a till sale produces and needs no special handling in reports,
 * revenue, customer history or the order list.
 *
 * It is a separate action rather than a loop over `recordManualSaleAction`
 * because migrating history differs from typing in today's sale on three
 * points, each of which that action is right to refuse:
 *
 *   1. Prices come from the sheet, not the catalogue. A sale from March was
 *      made at March's price, and re-pricing it at today's would quietly
 *      restate historical revenue.
 *   2. Stock is left alone. Those goods left the shelf months ago and the
 *      current count already reflects it. See ManualSaleContext.skip_inventory.
 *   3. The backdating window is years, not 90 days. The 90-day guard exists
 *      so a typo can't rewrite a closed period; an import is an explicit,
 *      reviewed, all-at-once act, so it gets its own longer limit.
 */

/** Imports may reach this far back. Long enough for real history, short
    enough that a mis-parsed date lands somewhere visibly wrong. */
const IMPORT_MAX_BACKDATE_DAYS = 365 * 5;

/** Tolerance for a client clock running slightly ahead of the server. */
const FUTURE_SKEW_MS = 5 * 60 * 1000;

/**
 * Shown against any sale the sheet left undated.
 *
 * Not exported: a "use server" module may only export async functions. The
 * review step warns in its own words anyway — it knows whether carry-down is
 * already on, so it can give the advice that actually applies.
 */
const UNDATED_MESSAGE =
  "Date not recorded — add one in the sheet, or tick “Carry dates down blank rows” if the date is written once per day.";

/** Ceiling per request. The client batches; this bounds one round trip. */
const MAX_SALES_PER_BATCH = 100;

/* ── Product matching ────────────────────────────────────────────────── */

type CatalogueProduct = {
  id: string;
  name: string;
  base_price: number;
  tax_rate: number;
  is_active: boolean;
  branch_id: string | null;
};

/**
 * Comparison form for a product reference: the catalogue's own name
 * fingerprint, so a sheet's "Pillow" finds the product the database would
 * refuse to create twice.
 */
function normaliseRef(value: string): string {
  return productNameKey(value);
}

/** Index a catalogue for lookup by product name. */
function indexCatalogue(products: CatalogueProduct[]) {
  const byName = new Map<string, CatalogueProduct>();

  for (const p of products) {
    const name = normaliseRef(p.name);
    // First writer wins, so a duplicate name resolves deterministically.
    if (name && !byName.has(name)) byName.set(name, p);
  }

  return (ref: string): CatalogueProduct | null => {
    const key = normaliseRef(ref);
    if (!key) return null;
    return byName.get(key) ?? null;
  };
}

async function loadCatalogue(
  supabase: Awaited<ReturnType<typeof createClient>>,
  branchId: string
): Promise<CatalogueProduct[]> {
  // Every page: a product past row 1,000 that went unmatched would be offered
  // for creation, and created a second time.
  return fetchAll<CatalogueProduct>(() =>
    supabase
      .from("products")
      .select("id, name, base_price, tax_rate, is_active, branch_id")
      .eq("branch_id", branchId)
      .eq("is_active", true)
      .order("id")
  );
}

/* ── Preflight ───────────────────────────────────────────────────────── */

export type PreflightResult =
  | {
      ok: true;
      /** Sheet names that matched nothing, with the price seen for each. */
      unmatched: { ref: string; suggested_price: number }[];
      matched: number;
    }
  | { ok: false; error: string };

/**
 * Resolve the sheet's product references against the catalogue without
 * writing anything, so the user can see what is missing and decide whether to
 * create it before committing to an import.
 */
export async function preflightSalesImportAction(input: {
  branch_id: string;
  refs: { ref: string; price: number | null }[];
}): Promise<PreflightResult> {
  const gate = await authorise();
  if (!gate.ok) return { ok: false, error: gate.error };
  if (!input.branch_id) return { ok: false, error: "Pick a branch." };

  const supabase = await createClient();
  const lookup = indexCatalogue(await loadCatalogue(supabase, input.branch_id));

  const unmatched: { ref: string; suggested_price: number }[] = [];
  let matched = 0;
  const seen = new Set<string>();

  for (const entry of input.refs) {
    const key = normaliseRef(entry.ref);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (lookup(entry.ref)) matched += 1;
    else
      unmatched.push({
        ref: entry.ref,
        suggested_price: entry.price && entry.price > 0 ? entry.price : 0,
      });
  }

  return { ok: true, unmatched, matched };
}

/* ── Import ──────────────────────────────────────────────────────────── */

export type ImportSalesInput = {
  branch_id: string;
  sales: DraftSale[];
  /**
   * Product names to create first, with the price to create them at and,
   * where the sheet carried a profit column, the cost that implies.
   */
  create_products?: { ref: string; price: number; cost?: number }[];
  /** Used when a row names no payment method. */
  default_payment_method: PaymentMethod;
  /**
   * Identifies one whole import — every batch of it. Stamped on each line so
   * a regretted import can be found and reversed as a unit, rather than by
   * voiding orders one at a time.
   */
  import_batch_id?: string;
};

export type ImportSalesResult =
  | {
      ok: true;
      imported: number;
      failed: { ref: string; rows: number[]; message: string }[];
      /** Sales already present from an earlier run, skipped rather than doubled. */
      duplicates: { ref: string; rows: number[] }[];
      /** Products created during this batch. */
      created_products: number;
      /** Sale total banked, for the summary. */
      total_value: number;
    }
  | { ok: false; error: string };


export async function importSalesAction(
  input: ImportSalesInput
): Promise<ImportSalesResult> {
  const gate = await authorise();
  if (!gate.ok) return { ok: false, error: gate.error };
  const { orgId, actorId } = gate;

  if (!input.branch_id) return { ok: false, error: "Pick a branch." };
  if (!input.sales?.length) return { ok: false, error: "Nothing to import." };
  if (input.sales.length > MAX_SALES_PER_BATCH) {
    return {
      ok: false,
      error: `Too many sales in one batch (max ${MAX_SALES_PER_BATCH}).`,
    };
  }

  const supabase = await createClient();

  // ── Create the products the user approved ──
  // Before the catalogue is indexed, so sales referencing them resolve in the
  // same pass.
  let createdProducts = 0;
  if (input.create_products?.length) {
    // Only names that still match nothing, once each: the catalogue may have
    // gained them since the preview, and a sheet can spell one name two ways.
    const existing = indexCatalogue(await loadCatalogue(supabase, input.branch_id));
    const seen = new Set<string>();
    const rows = input.create_products
      .filter((p) => {
        const key = normaliseRef(p.ref);
        if (!key || seen.has(key) || existing(p.ref)) return false;
        seen.add(key);
        return true;
      })
      .map((p) => ({
        org_id: orgId,
        branch_id: input.branch_id,
        name: p.ref.trim(),
        base_price: Number.isFinite(p.price) && p.price > 0 ? p.price : 0,
        // Selling price less the profit the sheet recorded is the cost the
        // book was working to, which gives a product created by the import a
        // real cost basis instead of a zero that would report every sale as
        // pure margin.
        cost_price:
          Number.isFinite(p.cost ?? NaN) && (p.cost ?? -1) >= 0 ? (p.cost as number) : 0,
        tax_rate: 0,
        unit: "each",
        // Same default as every other creation path: tracked from day one.
        // Imported history still doesn't move stock, so the count starts at 0
        // until someone records a Stock Adjustment — but the product shows up
        // in Inventory and stock reports immediately.
        track_inventory: true,
        is_active: true,
        metadata: { created_by_import: true },
      }));

    if (rows.length) {
      const { data: insertedProducts, error } = await supabase
        .from("products")
        .insert(rows)
        .select("id");
      if (error) return { ok: false, error: friendlyErrorMessage(error) };
      createdProducts = rows.length;

      // Same rule as createProductAction: a tracked product must have its
      // inventory row from day one, or it stays invisible to stock tracking.
      const invRows = (insertedProducts ?? []).map((p) => ({
        org_id: orgId,
        branch_id: input.branch_id,
        product_id: p.id,
        quantity: 0,
      }));
      if (invRows.length) {
        const { error: invError } = await supabase
          .from("inventory")
          .insert(invRows);
        if (invError) {
          console.error("[sales-import] inventory row creation failed:", invError);
        }
      }
    }
  }

  const lookup = indexCatalogue(await loadCatalogue(supabase, input.branch_id));

  // ── Customers ──
  // Matched against existing records only. An unmatched name is kept in the
  // sale's notes rather than turned into a customer record: a migration sheet
  // is full of inconsistent spellings, and inventing a customer per variant
  // would leave the CRM worse than not linking at all.
  const customerNames = [
    ...new Set(
      input.sales
        .map((s) => s.customer)
        .filter((c): c is string => Boolean(c))
        .map((c) => c.trim())
    ),
  ];
  const customerByName = new Map<string, string>();
  if (customerNames.length) {
    const { data } = await supabase
      .from("customers")
      .select("id, name")
      .eq("org_id", orgId);
    for (const c of (data ?? []) as { id: string; name: string }[]) {
      const key = normaliseRef(c.name);
      if (key && !customerByName.has(key)) customerByName.set(key, c.id);
    }
  }

  const currency = await resolveCurrency(supabase, orgId);

  const now = Date.now();
  const oldest = now - IMPORT_MAX_BACKDATE_DAYS * 24 * 60 * 60 * 1000;

  const failed: { ref: string; rows: number[]; message: string }[] = [];
  const duplicates: { ref: string; rows: number[] }[] = [];
  let imported = 0;
  let totalValue = 0;

  // ── Already imported? ──
  // One query for the batch. The UNIQUE constraint on orders.offline_id is
  // the thing that actually guarantees this, but checking first is what lets
  // the summary say "42 already imported" instead of surfacing 42 database
  // errors the user has to interpret.
  // Positional, not keyed by ref: a sheet with no receipt numbers gets
  // synthetic refs, and tying identity to them would break the moment two
  // batches were built differently.
  const offlineIds = await Promise.all(
    input.sales.map((sale) =>
      deterministicOfflineId(orgId, input.branch_id, sale.dedupe_key || sale.ref)
    )
  );
  const alreadyImported = new Set<string>();
  const idList = [...new Set(offlineIds)];
  if (idList.length) {
    const { data: existing } = await supabase
      .from("orders")
      .select("offline_id")
      .in("offline_id", idList);
    for (const row of (existing ?? []) as { offline_id: string | null }[]) {
      if (row.offline_id) alreadyImported.add(row.offline_id);
    }
  }

  for (const [saleIndex, sale] of input.sales.entries()) {
    const offlineId = offlineIds[saleIndex];
    if (alreadyImported.has(offlineId)) {
      duplicates.push({ ref: sale.ref, rows: sale.rows });
      continue;
    }
    const fail = (message: string) =>
      failed.push({ ref: sale.ref, rows: sale.rows, message });

    // ── When ──
    //
    // The date is taken from the sheet exactly as written — coerceDate reads
    // 30/12/2025, 2025-12-30, Excel serials and the rest, and the whole column
    // votes on day/month vs month/day before any row is read.
    //
    // A row with no date at all is refused rather than imported. orders
    // .created_at cannot be null, so importing it would mean stamping it with
    // today — inventing a date the book never recorded and quietly adding a
    // months-old sale to today's takings. Better to name the rows and let the
    // sheet be corrected.
    if (!sale.occurred_at) {
      fail(UNDATED_MESSAGE);
      continue;
    }
    const when = new Date(sale.occurred_at);
    if (Number.isNaN(when.getTime())) {
      fail("That date isn't valid.");
      continue;
    }
    if (when.getTime() > now + FUTURE_SKEW_MS) {
      fail("Dated in the future.");
      continue;
    }
    if (when.getTime() < oldest) {
      fail(`Older than the ${IMPORT_MAX_BACKDATE_DAYS / 365}-year import limit.`);
      continue;
    }
    const occurredAt = when.toISOString();

    // ── Lines ──
    // Priced from the sheet, but every total is computed here. A client that
    // posts its own arithmetic cannot move the figure that reaches revenue.
    const items = [];
    let subtotal = 0;
    let discountTotal = 0;
    let lineError: string | null = null;

    for (const line of sale.lines) {
      const product = lookup(line.product_ref);
      if (!product) {
        lineError = `"${line.product_ref}" isn't in the catalogue.`;
        break;
      }
      if (product.branch_id && product.branch_id !== input.branch_id) {
        lineError = `"${product.name}" belongs to another branch.`;
        break;
      }
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        lineError = `Quantity for "${line.product_ref}" isn't valid.`;
        break;
      }

      const unitPrice =
        line.unit_price !== null && Number.isFinite(line.unit_price) && line.unit_price >= 0
          ? line.unit_price
          : Number(product.base_price);

      const gross = unitPrice * line.quantity;
      const discount = Math.min(Math.max(line.discount_amount ?? 0, 0), gross);
      const net = gross - discount;

      subtotal += gross;
      discountTotal += discount;

      items.push({
        product_id: product.id,
        variant_id: null,
        product_name: product.name,
        quantity: line.quantity,
        unit_price: unitPrice,
        discount_amount: discount,
        // Tax is deliberately zero on an import. The figures in a sales
        // history are what the business actually took; adding today's tax
        // rate on top would restate that history upward and stop the
        // imported totals reconciling with the sheet they came from.
        tax_amount: 0,
        total_amount: net,
        // Reference figures the sheet carried. Recorded against the line so
        // the history keeps what the book said, and pointedly kept out of
        // the arithmetic above: profit is a slice of the price, not money on
        // top of it, and an expense is not revenue at all.
        // `orders` has no metadata column, so the batch stamp rides on the
        // lines. That is enough to find every order from one import:
        //   select order_id from order_items
        //   where metadata->>'import_batch' = '…'
        metadata: {
          imported: true,
          ...(input.import_batch_id
            ? { import_batch: input.import_batch_id }
            : {}),
          ...(line.profit !== null ? { profit: line.profit } : {}),
          ...(line.expense !== null ? { expense: line.expense } : {}),
        },
      });
    }

    if (lineError) {
      fail(lineError);
      continue;
    }
    if (!items.length) {
      fail("No usable lines.");
      continue;
    }

    const total = subtotal - discountTotal;
    if (!(total > 0)) {
      fail("Sale total is zero.");
      continue;
    }

    // ── Customer ──
    const customerId = sale.customer
      ? customerByName.get(normaliseRef(sale.customer)) ?? null
      : null;
    const unmatchedCustomer = sale.customer && !customerId ? sale.customer : null;

    const noteParts = [
      sale.notes,
      unmatchedCustomer ? `Customer (from import): ${unmatchedCustomer}` : null,
      sale.ref && !sale.ref.startsWith("row:") ? `Imported receipt ${sale.ref}` : "Imported sale",
    ].filter(Boolean);

    const result = await processCheckout({
      branch_id: input.branch_id,
      cashier_id: actorId,
      customer_id: customerId,
      currency,
      // Derived from the sale's own content, not random. This is what makes
      // re-uploading a corrected sheet safe.
      offline_id: offlineId,
      notes: noteParts.join(" · "),
      items,
      payments: [
        { method: sale.payment_method ?? input.default_payment_method, amount: total },
      ],
      subtotal,
      discount_amount: discountTotal,
      tax_amount: 0,
      total_amount: total,
      manual: {
        occurred_at: occurredAt,
        // The whole reason this is not a till sale: see the note on the flag.
        skip_inventory: true,
      },
    });

    if (!result.ok) {
      // Two runs overlapping — a double-click, or a retry racing the first
      // attempt — get past the pre-check and are stopped by the UNIQUE
      // constraint instead. That is the constraint doing its job, not a
      // failure, so it is reported as the duplicate it is.
      if (/already exists/i.test(result.error)) {
        duplicates.push({ ref: sale.ref, rows: sale.rows });
        continue;
      }
      fail(result.error);
      continue;
    }

    imported += 1;
    totalValue += total;
  }

  // ── Audit ──
  // Best-effort, like the manual path: the sales are committed and a logging
  // failure must not present as a failed import.
  if (imported > 0) {
    void supabase
      .from("audit_logs")
      .insert({
        org_id: orgId,
        user_id: actorId,
        action: "sales_imported",
        entity_type: "order",
        entity_id: null,
        new_values: {
          branch_id: input.branch_id,
          imported,
          failed: failed.length,
          duplicates: duplicates.length,
          import_batch: input.import_batch_id ?? null,
          created_products: createdProducts,
          total_value: totalValue,
          currency,
          imported_at: new Date().toISOString(),
        },
      })
      .then(({ error }) => {
        if (error) console.error("[sales-import] audit failed:", error);
      });
  }

  revalidatePath("/orders");
  revalidatePath("/reports");

  return {
    ok: true,
    imported,
    failed,
    duplicates,
    created_products: createdProducts,
    total_value: totalValue,
  };
}

/* ── Shared helpers ──────────────────────────────────────────────────── */

type Gate =
  | { ok: true; orgId: string; actorId: string }
  | { ok: false; error: string };

/**
 * Same three conditions the manual sale form uses, for the same reasons:
 * back office only, the Sales module's own gate, and the authority to take
 * money — which excludes accountants, who may read sales but not create them.
 */
async function authorise(): Promise<Gate> {
  const ctx = await loadGuardedSession();
  if (!ctx.user) return { ok: false, error: "Not authenticated" };
  if (
    !ctx.permissions.back_office_enabled ||
    !ctx.permissions.back_office.includes("view_sales_reports") ||
    !ctx.permissions.pos.includes("accept_payments")
  ) {
    return { ok: false, error: "You don't have permission to import sales." };
  }
  return {
    ok: true,
    orgId: ctx.user.org_id,
    actorId: ctx.effectiveUserId ?? ctx.user.id,
  };
}

async function resolveCurrency(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string
): Promise<string> {
  const { data } = await supabase
    .from("organisations")
    .select("settings")
    .eq("id", orgId)
    .maybeSingle();
  return ((data?.settings as { currency?: string } | null)?.currency) || "GHS";
}
