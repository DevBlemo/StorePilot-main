"use server";

import { createClient } from "@/lib/supabase/server";
import { checkLifetimeQuota } from "@/lib/capabilities/enforce";
import { QuotaExceededError } from "@/lib/capabilities/types";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { toUnitCode } from "@/lib/units";
import { indexProductNames, productNameKey } from "@/lib/products/identity";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Product, ProductDisplayShape } from "@/types/database";

export type CreateProductInput = {
  /**
   * Branch this product belongs to. Required since migration 00041 made
   * products branch-scoped. Callers pass the user's active branch from
   * the auth store.
   */
  branch_id: string;
  name: string;
  description?: string | null;
  category_id?: string | null;
  base_price: number;
  cost_price?: number;
  tax_rate?: number;
  unit?: string;
  image_url?: string | null;
  display_color?: string | null;
  display_shape?: ProductDisplayShape | null;
  track_inventory?: boolean;
  track_expiry?: boolean;
  is_favorite?: boolean;
  metadata?: Record<string, unknown>;
  /** Opening stock at this branch — recorded with a 'received' audit entry
      so the stock history starts complete. Ignored unless track_inventory. */
  initial_quantity?: number;
  /** Low-stock alert threshold. Omitted = table default (10). */
  reorder_point?: number;
  /**
   * Products the user looked at and said "this is a different product":
   * similar names, or a removed product with the same name. Recorded on the
   * new product so the decision is in its history.
   */
  confirmed_distinct_from?: string[];
};

/** An existing product a new name collides with, as the user is shown it. */
export type DuplicateMatch = {
  id: string;
  name: string;
  is_active: boolean;
  base_price: number;
  unit: string;
  track_inventory: boolean;
  /** Stock at this branch; null when the product doesn't track stock. */
  quantity: number | null;
};

/**
 *  exact    — an active product already has this name. Never overridden.
 *  archived — a removed product has this name. Restore it, or confirm.
 *  similar  — active products with nearly the same name. Confirm to continue.
 */
export type DuplicateCheck = {
  kind: "exact" | "archived" | "similar";
  matches: DuplicateMatch[];
};

export type CreateProductResult =
  | { ok: true; product: Product }
  | { ok: false; error: string; duplicate?: DuplicateCheck };

type ServerClient = Awaited<ReturnType<typeof createClient>>;

type BranchProduct = {
  id: string;
  name: string;
  is_active: boolean;
  base_price: number;
  unit: string;
  track_inventory: boolean;
};

/**
 * Every product in one branch, active and archived, past the API's 1,000-row
 * page: a name check that silently missed the rest would let through exactly
 * the duplicates it exists to stop.
 */
async function loadBranchProducts(
  supabase: ServerClient,
  orgId: string,
  branchId: string
): Promise<BranchProduct[]> {
  try {
    return await fetchAll<BranchProduct>(() =>
      supabase
        .from("products")
        .select("id, name, is_active, base_price, unit, track_inventory")
        .eq("org_id", orgId)
        .eq("branch_id", branchId)
        .order("id")
    );
  } catch (e) {
    throw new Error(friendlyErrorMessage(e));
  }
}

/** Attach each match's stock at the branch, for the "already exists" panel. */
async function describeMatches(
  supabase: ServerClient,
  branchId: string,
  products: BranchProduct[]
): Promise<DuplicateMatch[]> {
  if (products.length === 0) return [];
  const { data } = await supabase
    .from("inventory")
    .select("product_id, quantity")
    .eq("branch_id", branchId)
    .is("variant_id", null)
    .in("product_id", products.map((p) => p.id));
  const qty = new Map(
    ((data ?? []) as { product_id: string; quantity: number }[]).map((r) => [
      r.product_id,
      Number(r.quantity),
    ])
  );
  return products.map((p) => ({
    id: p.id,
    name: p.name,
    is_active: p.is_active,
    base_price: Number(p.base_price),
    unit: p.unit,
    track_inventory: p.track_inventory,
    quantity: p.track_inventory ? qty.get(p.id) ?? 0 : null,
  }));
}

/**
 * Whether a new product called `name` may be created, and if not, why.
 * Returns null when it's clear to go ahead.
 */
async function checkNewProductName(
  supabase: ServerClient,
  orgId: string,
  branchId: string,
  name: string,
  confirmed: Set<string>
): Promise<{ error: string; duplicate: DuplicateCheck } | { confirmedMatches: BranchProduct[] }> {
  const find = indexProductNames(await loadBranchProducts(supabase, orgId, branchId));
  const found = find(name);

  if (found.exact.length > 0) {
    return {
      error: `"${found.exact[0].name}" is already in your products.`,
      duplicate: {
        kind: "exact",
        matches: await describeMatches(supabase, branchId, found.exact),
      },
    };
  }
  if (found.archived.some((p) => !confirmed.has(p.id))) {
    return {
      error: `A product called "${found.archived[0].name}" was removed earlier.`,
      duplicate: {
        kind: "archived",
        matches: await describeMatches(supabase, branchId, found.archived),
      },
    };
  }
  if (found.similar.some((p) => !confirmed.has(p.id))) {
    return {
      error: "This looks like a product you already have.",
      duplicate: {
        kind: "similar",
        matches: await describeMatches(supabase, branchId, found.similar),
      },
    };
  }
  return { confirmedMatches: [...found.archived, ...found.similar] };
}

/**
 * Create a single product. Goes through a server action (not a direct
 * client insert) so the products.count capability quota can be enforced
 * server-side. The QuotaExceededError surfaces as a friendly upgrade
 * message.
 */
export async function createProductAction(
  input: CreateProductInput
): Promise<CreateProductResult> {
  if (!input.name?.trim()) return { ok: false, error: "Product name is required" };
  if (!input.branch_id) return { ok: false, error: "Branch is required" };
  if (!Number.isFinite(input.base_price) || input.base_price < 0) {
    return { ok: false, error: "Base price must be a non-negative number" };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .maybeSingle();
  const orgId = (profile?.org_id as string | undefined) ?? null;
  if (!orgId) return { ok: false, error: "Profile not found" };

  // Verify the supplied branch belongs to the caller's org. Defends
  // against branch_id forgery from a malicious client even though RLS
  // also catches it on insert.
  const { data: branch } = await supabase
    .from("branches")
    .select("id")
    .eq("id", input.branch_id)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!branch) return { ok: false, error: "Branch not found for this organisation" };

  // Same product twice is refused here with the existing product to show the
  // user; the database index (00098) refuses it anyway if two saves race.
  let nameCheck: Awaited<ReturnType<typeof checkNewProductName>>;
  try {
    nameCheck = await checkNewProductName(
      supabase,
      orgId,
      input.branch_id,
      input.name,
      new Set(input.confirmed_distinct_from ?? [])
    );
  } catch (e) {
    return { ok: false, error: friendlyErrorMessage(e, "Couldn't check your products. Please try again.") };
  }
  if ("duplicate" in nameCheck) {
    return { ok: false, error: nameCheck.error, duplicate: nameCheck.duplicate };
  }
  const confirmedDifferent = nameCheck.confirmedMatches;

  // Lifetime quota — count of active products. Soft-deactivating a
  // product (is_active=false) frees a slot.
  const { count: productCount } = await supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("is_active", true);

  try {
    await checkLifetimeQuota("products.count", productCount ?? 0);
  } catch (e) {
    if (e instanceof QuotaExceededError) {
      const limit = e.limit ?? 0;
      return {
        ok: false,
        error: `Your plan allows up to ${limit.toLocaleString()} active products. Upgrade or deactivate unused products to add more.`,
      };
    }
    throw e;
  }

  const { data, error } = await supabase
    .from("products")
    .insert({
      org_id: orgId,
      branch_id: input.branch_id,
      name: input.name.trim(),
      description: input.description ?? null,
      category_id: input.category_id ?? null,
      base_price: input.base_price,
      cost_price: input.cost_price ?? 0,
      tax_rate: input.tax_rate ?? 0,
      unit: input.unit ?? "each",
      image_url: input.image_url ?? null,
      display_color: input.display_color ?? null,
      display_shape: input.display_shape ?? null,
      track_inventory: input.track_inventory ?? true,
      track_expiry: input.track_expiry ?? false,
      is_favorite: input.is_favorite ?? false,
      metadata: {
        ...(input.metadata ?? {}),
        // Who decided this wasn't a duplicate, and of what. Lands in the
        // activity trail with the rest of the new product.
        ...(confirmedDifferent.length > 0
          ? {
              duplicate_check: {
                confirmed_different_from: confirmedDifferent.map((p) => ({
                  id: p.id,
                  name: p.name,
                })),
                confirmed_by: user.id,
                confirmed_at: new Date().toISOString(),
              },
            }
          : {}),
      },
      is_active: true,
    })
    .select("*")
    .single();

  if (error || !data) {
    // Lost a race with another save of the same name: show what won.
    if (error?.code === "23505" && /uq_products_branch_name_key/.test(error.message ?? "")) {
      const again = await checkNewProductName(supabase, orgId, input.branch_id, input.name, new Set());
      if ("duplicate" in again) {
        return { ok: false, error: again.error, duplicate: again.duplicate };
      }
    }
    return {
      ok: false,
      error: friendlyErrorMessage(
        error,
        "Couldn't create the product. Please try again."
      ),
    };
  }

  // A tracked product must exist in `inventory` from day one — that row is
  // what the Inventory page lists and what checkout decrements. Without it
  // the product is invisible to stock tracking until a manual adjustment.
  if (data.track_inventory) {
    const initialQty = Math.max(0, input.initial_quantity ?? 0);
    const { error: invError } = await supabase.from("inventory").insert({
      org_id: orgId,
      branch_id: input.branch_id,
      product_id: data.id,
      quantity: initialQty,
      ...(input.reorder_point !== undefined && input.reorder_point >= 0
        ? { reorder_point: input.reorder_point }
        : {}),
    });
    if (invError) {
      // Never fail product creation over the stock row — log and move on;
      // the backfill migration (00070) also sweeps up any stragglers.
      console.error("[products] inventory row creation failed:", invError);
    } else if (initialQty > 0) {
      // Opening stock is a real stock movement — audit it like any other
      // adjustment so View History tells the full story from unit one.
      const { error: adjError } = await supabase
        .from("stock_adjustments")
        .insert({
          org_id: orgId,
          branch_id: input.branch_id,
          product_id: data.id,
          adjusted_by: user.id,
          quantity_change: initialQty,
          reason: "received",
          notes: "Initial stock at product creation",
        });
      if (adjError) {
        console.error("[products] initial stock audit failed:", adjError);
      }
    }
  }

  return { ok: true, product: data as Product };
}

export type ImportProductRow = {
  name: string;
  category?: string | null;
  description?: string | null;
  /**
   * null/absent = missing from the file. A new product is created at 0 (the
   * Products page flags it "No price" and the till won't sell it); an
   * existing product keeps its current value. Same for cost, tax and unit —
   * an incomplete re-import fills gaps, it never blanks what's there.
   */
  base_price: number | null;
  cost_price?: number | null;
  /** FRACTION, not a percentage — 0.15 is 15%. The parser converts. */
  tax_rate?: number | null;
  unit?: string | null;
  track_inventory?: boolean;
  track_expiry?: boolean;
  /**
   * Opening stock in BASE units. Applied only when the product is created:
   * a product already being traded on has a stock figure built from its own
   * sales, stock takes and deliveries, and a re-import must not flatten it.
   */
  opening_stock?: number | null;
  reorder_point?: number | null;
  reorder_qty?: number | null;
};

/** A larger pack layered on top of a product's base unit (migration 00080). */
export type ImportProductUnit = {
  /** Product name, matched against the products in the same import. */
  product_ref: string;
  name: string;
  /** Base units inside one of these. Always > 1. */
  factor: number;
  price?: number | null;
  is_stock_unit?: boolean;
  is_default_sale_unit?: boolean;
  is_sellable?: boolean;
};

export type ImportProductsResult = {
  ok: boolean;
  inserted: number;
  updated: number;
  failed: number;
  /** Pack units written across all products. */
  units_written: number;
  /**
   * Rows whose stock figure was left alone because the product already
   * existed. Reported rather than silently dropped — a user who expected
   * their opening counts to land needs to know they didn't.
   */
  stock_skipped: number;
  errors: { row: number; message: string }[];
};

const CHUNK = 100;

/** What an import row would do, worked out before anything is written. */
export type ImportNameCheck = {
  name: string;
  /**
   *  new     — nothing like it; it will be created.
   *  update  — same name as an active product; its details are updated.
   *  restore — same name as a removed product; it comes back, history and all.
   *  similar — nearly the same name as active products; the user decides.
   */
  status: "new" | "update" | "restore" | "similar";
  match?: { id: string; name: string };
  similar?: { id: string; name: string }[];
};

/**
 * Preview an import against the branch's products by name, so the person
 * importing sees what will be created, updated or restored, and decides
 * about near-matches, before anything is written.
 */
export async function checkProductImportAction(
  names: string[],
  branchId: string
): Promise<{ ok: true; rows: ImportNameCheck[] } | { ok: false; error: string }> {
  if (!branchId) return { ok: false, error: "Select a branch first." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };
  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile?.org_id) return { ok: false, error: "Profile not found" };

  try {
    const find = indexProductNames(
      await loadBranchProducts(supabase, profile.org_id as string, branchId)
    );
    const ref = (p: { id: string; name: string }) => ({ id: p.id, name: p.name });
    const rows = names.map((name): ImportNameCheck => {
      const found = find(name);
      if (found.exact.length) return { name, status: "update", match: ref(found.exact[0]) };
      if (found.similar.length) {
        return { name, status: "similar", similar: found.similar.map(ref) };
      }
      if (found.archived.length) return { name, status: "restore", match: ref(found.archived[0]) };
      return { name, status: "new" };
    });
    return { ok: true, rows };
  } catch (e) {
    return { ok: false, error: friendlyErrorMessage(e, "Couldn't check your products. Please try again.") };
  }
}

/**
 * Bulk-upsert products parsed from a file. Rows match existing products in
 * the branch by name fingerprint (lib/products/identity.ts), so re-running
 * the import updates instead of duplicating.
 *
 * `decisions` settles near-matches the preview showed, keyed by the row's
 * name key: an existing product id ("same product, update it") or "new".
 * A near-match with no decision is refused rather than guessed.
 *
 * Categories referenced by name are auto-created on the fly (also
 * branch-scoped).
 */
export async function importProductsAction(
  rows: ImportProductRow[],
  branchId: string,
  units?: ImportProductUnit[],
  decisions?: Record<string, string>
): Promise<ImportProductsResult> {
  if (!branchId) {
    return {
      ok: false,
      inserted: 0,
      updated: 0,
      units_written: 0,
      stock_skipped: 0,
      failed: rows.length,
      errors: [{ row: 0, message: "Branch is required for product import" }],
    };
  }

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, inserted: 0, updated: 0, units_written: 0, stock_skipped: 0, failed: rows.length, errors: [{ row: 0, message: "Not authenticated" }] };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id, role")
    .eq("id", user.id)
    .single();

  if (!profile) {
    return { ok: false, inserted: 0, updated: 0, units_written: 0, stock_skipped: 0, failed: rows.length, errors: [{ row: 0, message: "Profile not found" }] };
  }

  const orgId = profile.org_id as string;

  // Capability gate: we don't know up-front how many of the rows are
  // inserts vs updates (name dedup happens later), so cap once based
  // on the worst case (all rows would be new). If the worst case fits,
  // we proceed; otherwise we fall back to per-chunk verification below
  // so partial imports still succeed within the limit.
  const { count: existingProducts } = await supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("is_active", true);

  let remainingProductSlots: number | null;
  try {
    const resolved = await checkLifetimeQuota(
      "products.count",
      existingProducts ?? 0,
      0 // just resolve the limit; per-chunk checks below enforce the actual cap
    );
    const limit =
      typeof resolved.value === "number"
        ? resolved.value
        : Number(resolved.value);
    remainingProductSlots =
      limit === -1 ? null : Math.max(0, limit - (existingProducts ?? 0));
  } catch (e) {
    if (e instanceof QuotaExceededError) {
      return {
        ok: false,
        inserted: 0,
        updated: 0,
        units_written: 0,
        stock_skipped: 0,
        failed: rows.length,
        errors: [
          {
            row: 0,
            message: `Your plan allows up to ${(e.limit ?? 0).toLocaleString()} active products. Upgrade or deactivate to import more.`,
          },
        ],
      };
    }
    throw e;
  }

  // Pre-fetch existing categories for THIS BRANCH so we can resolve the
  // `category` text column to a UUID. Each branch has its own category
  // list (00041), so we filter by branch.
  const { data: existingCategories } = await supabase
    .from("categories")
    .select("id, name")
    .eq("org_id", orgId)
    .eq("branch_id", branchId);

  const categoryByName = new Map<string, string>();
  for (const c of (existingCategories as { id: string; name: string }[] | null) ?? []) {
    categoryByName.set(c.name.trim().toLowerCase(), c.id);
  }

  const newCategoryNames = new Set<string>();
  for (const row of rows) {
    const name = row.category?.trim();
    if (name && !categoryByName.has(name.toLowerCase())) {
      newCategoryNames.add(name);
    }
  }

  if (newCategoryNames.size > 0) {
    const { data: created, error: catErr } = await supabase
      .from("categories")
      .insert(
        Array.from(newCategoryNames).map((n) => ({
          org_id: orgId,
          branch_id: branchId,
          name: n,
        }))
      )
      .select("id, name");

    if (catErr) {
      return {
        ok: false,
        inserted: 0,
        updated: 0,
        units_written: 0,
        stock_skipped: 0,
        failed: rows.length,
        errors: [
          {
            row: 0,
            message: friendlyErrorMessage(
              catErr,
              "Couldn't create the new categories from the file. Please try again."
            ),
          },
        ],
      };
    }
    for (const c of (created as { id: string; name: string }[] | null) ?? []) {
      categoryByName.set(c.name.trim().toLowerCase(), c.id);
    }
  }

  // Every product in the target branch, matched by name fingerprint. Scoped
  // to the branch: the same name in a different branch is a distinct row by
  // design after 00041.
  let branchProducts: BranchProduct[];
  try {
    branchProducts = await loadBranchProducts(supabase, orgId, branchId);
  } catch (e) {
    return {
      ok: false,
      inserted: 0,
      updated: 0,
      units_written: 0,
      stock_skipped: 0,
      failed: rows.length,
      errors: [{ row: 0, message: friendlyErrorMessage(e) }],
    };
  }
  const findName = indexProductNames(branchProducts);
  const activeIds = new Set(branchProducts.filter((p) => p.is_active).map((p) => p.id));
  const seenKeys = new Set<string>();

  const errors: { row: number; message: string }[] = [];
  let inserted = 0;
  let updated = 0;
  let stockSkipped = 0;
  /** Name key → product id, for attaching the Units sheet afterwards. */
  const resolvedIds = new Map<string, string>();

  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    // The source row travels with each payload: the stock figures live on a
    // different table, and matching them back up positionally after the insert
    // would put one product's opening count against another's.
    const inserts: { payload: Record<string, unknown>; source: ImportProductRow }[] = [];
    const updates: {
      id: string;
      key: string;
      row: Record<string, unknown>;
      source: ImportProductRow;
    }[] = [];

    chunk.forEach((row, j) => {
      const rowIndex = i + j + 2; // +2 for header + 1-based
      try {
        if (!row.name?.trim()) throw new Error("Missing name");
        const key = productNameKey(row.name);
        if (!key) throw new Error(`"${row.name}" has no letters or numbers in its name.`);
        if (seenKeys.has(key)) {
          throw new Error(`"${row.name}" is in the file more than once. Only the first was imported.`);
        }
        seenKeys.add(key);
        if (
          row.base_price !== null &&
          row.base_price !== undefined &&
          (!Number.isFinite(row.base_price) || row.base_price < 0)
        ) {
          throw new Error("Invalid base_price");
        }

        const categoryId = row.category
          ? categoryByName.get(row.category.trim().toLowerCase()) ?? null
          : null;

        const payload = {
          org_id: orgId,
          branch_id: branchId,
          name: row.name.trim(),
          description: row.description?.trim() || null,
          category_id: categoryId,
          base_price: row.base_price ?? 0,
          cost_price: row.cost_price ?? 0,
          tax_rate: row.tax_rate ?? 0,
          // "each" rather than "unit": it is what createProductAction and the
          // product form both default to, and the base unit is the anchor for
          // every stock figure on the row.
          unit: row.unit?.trim() || "each",
          track_inventory: row.track_inventory ?? true,
          track_expiry: row.track_expiry ?? false,
          is_active: true,
        };

        // Which product this row is, if any. Same name always wins; then the
        // choice made in the preview; then a removed product with this name,
        // which comes back rather than being created a second time.
        const found = findName(row.name);
        const decision = decisions?.[key];
        let existingId: string | undefined;
        if (found.exact.length > 0) {
          existingId = found.exact[0].id;
        } else if (decision && decision !== "new") {
          if (!activeIds.has(decision)) {
            throw new Error(`The product you matched "${row.name}" to is no longer in your products.`);
          }
          existingId = decision;
        } else if (found.similar.length > 0 && decision !== "new") {
          throw new Error(
            `"${row.name}" looks like "${found.similar[0].name}". Choose in the import screen whether it's the same product.`
          );
        } else if (found.archived.length > 0 && decision !== "new") {
          existingId = found.archived[0].id;
        }

        if (existingId) {
          // Fields the file left blank are left alone on an existing product,
          // and so is its name: the file only had to match it.
          const update: Record<string, unknown> = { ...payload };
          delete update.name;
          if (row.base_price === null || row.base_price === undefined) delete update.base_price;
          if (row.cost_price === null || row.cost_price === undefined) delete update.cost_price;
          if (row.tax_rate === null || row.tax_rate === undefined) delete update.tax_rate;
          if (!row.unit?.trim()) delete update.unit;
          updates.push({ id: existingId, key, row: update, source: row });
        } else {
          inserts.push({ payload, source: row });
        }
      } catch (err) {
        errors.push({
          row: rowIndex,
          message: friendlyErrorMessage(err, "This row couldn't be read."),
        });
      }
    });

    if (inserts.length) {
      // Per-chunk capacity check. Updates don't consume new slots.
      let toInsert = inserts;
      if (remainingProductSlots !== null) {
        if (remainingProductSlots <= 0) {
          for (let k = 0; k < inserts.length; k++) {
            errors.push({
              row: i + k + 2,
              message: "Product quota reached for this plan",
            });
          }
          continue;
        }
        if (inserts.length > remainingProductSlots) {
          // Truncate to fit; surface the rest as quota errors.
          toInsert = inserts.slice(0, remainingProductSlots);
          for (let k = remainingProductSlots; k < inserts.length; k++) {
            errors.push({
              row: i + k + 2,
              message: "Product quota reached for this plan",
            });
          }
        }
      }
      const { data: insertedRows, error } = await supabase
        .from("products")
        .insert(toInsert.map((t) => t.payload))
        .select("id, name, branch_id, track_inventory");
      if (error) {
        errors.push({ row: i, message: friendlyErrorMessage(error) });
      } else {
        inserted += toInsert.length;
        if (remainingProductSlots !== null) {
          remainingProductSlots -= toInsert.length;
        }

        // Match each new row back to the sheet row that produced it by name,
        // the same identity the dedupe above used. Never by position:
        // RETURNING order is not part of the contract.
        const sourceByName = new Map<string, ImportProductRow>();
        for (const t of toInsert) {
          sourceByName.set(productNameKey(t.payload.name as string), t.source);
        }

        const invRows: Record<string, unknown>[] = [];
        const adjustments: Record<string, unknown>[] = [];

        for (const p of (insertedRows ?? []) as {
          id: string;
          name: string;
          branch_id: string;
          track_inventory: boolean;
        }[]) {
          resolvedIds.set(productNameKey(p.name), p.id);

          if (!p.track_inventory) continue;
          const source = sourceByName.get(productNameKey(p.name));

          const opening = Math.max(0, Number(source?.opening_stock ?? 0) || 0);
          invRows.push({
            org_id: orgId,
            branch_id: p.branch_id,
            product_id: p.id,
            quantity: opening,
            ...(source?.reorder_point !== null && source?.reorder_point !== undefined
              ? { reorder_point: source.reorder_point }
              : {}),
            ...(source?.reorder_qty !== null && source?.reorder_qty !== undefined
              ? { reorder_qty: source.reorder_qty }
              : {}),
          });

          // Opening stock is a real stock movement. Recording it the same way
          // createProductAction does means View History reads correctly from
          // unit one instead of starting with an unexplained balance.
          if (opening > 0) {
            adjustments.push({
              org_id: orgId,
              branch_id: p.branch_id,
              product_id: p.id,
              adjusted_by: user.id,
              quantity_change: opening,
              reason: "received",
              notes: "Opening stock from product import",
            });
          }
        }

        if (invRows.length > 0) {
          const { error: invError } = await supabase
            .from("inventory")
            .insert(invRows);
          if (invError) {
            console.error("[products] import inventory rows failed:", invError);
          }
        }
        if (adjustments.length > 0) {
          const { error: adjError } = await supabase
            .from("stock_adjustments")
            .insert(adjustments);
          if (adjError) {
            // The stock is already on the shelf as far as inventory is
            // concerned; a missing audit line must not fail the import.
            console.error("[products] opening stock audit failed:", adjError);
          }
        }
      }
    }

    for (const u of updates) {
      const { error } = await supabase
        .from("products")
        .update(u.row)
        .eq("id", u.id);
      if (error) {
        errors.push({ row: i, message: friendlyErrorMessage(error) });
        continue;
      }
      updated += 1;
      resolvedIds.set(u.key, u.id);

      // Thresholds are configuration and safe to re-apply. The quantity is
      // not: it has been moved by sales, stock takes and deliveries since the
      // product was created, and a spreadsheet written last week must not
      // reset it. Counted so the summary can say so out loud.
      if (u.source.opening_stock !== null && u.source.opening_stock !== undefined) {
        stockSkipped += 1;
      }
      const thresholds: Record<string, number> = {};
      if (u.source.reorder_point !== null && u.source.reorder_point !== undefined) {
        thresholds.reorder_point = u.source.reorder_point;
      }
      if (u.source.reorder_qty !== null && u.source.reorder_qty !== undefined) {
        thresholds.reorder_qty = u.source.reorder_qty;
      }
      if (Object.keys(thresholds).length > 0) {
        const { error: invError } = await supabase
          .from("inventory")
          .update(thresholds)
          .eq("product_id", u.id)
          .eq("branch_id", branchId)
          .is("variant_id", null);
        if (invError) {
          console.error("[products] reorder threshold update failed:", invError);
        }
      }
    }
  }

  // ── Pack units ──
  // Last, because every unit has to hang off a product id that now exists.
  // Written with upsert-by-(product, code) semantics for the same reason the
  // products above are: re-running the import must not leave a product with
  // two "Box" rows, and UNIQUE (product_id, code) covers retired rows too.
  let unitsWritten = 0;
  for (const unit of units ?? []) {
    const productId = resolvedIds.get(productNameKey(unit.product_ref));
    if (!productId) {
      errors.push({
        row: 0,
        message: `Pack unit "${unit.name}" couldn't be attached — no product matched "${unit.product_ref}".`,
      });
      continue;
    }
    if (!(unit.factor > 1)) {
      errors.push({
        row: 0,
        message: `Pack unit "${unit.name}" must contain more than 1 base unit.`,
      });
      continue;
    }

    const code = toUnitCode(unit.name);
    const { error: unitError } = await supabase.from("product_units").upsert(
      {
        org_id: orgId,
        product_id: productId,
        name: unit.name.trim(),
        code,
        factor: unit.factor,
        price: unit.price ?? null,
        is_stock_unit: unit.is_stock_unit ?? false,
        is_default_sale_unit: unit.is_default_sale_unit ?? false,
        is_sellable: unit.is_sellable ?? true,
        is_active: true,
      },
      { onConflict: "product_id,code" }
    );
    if (unitError) {
      errors.push({
        row: 0,
        message: friendlyErrorMessage(
          unitError,
          `Couldn't save the "${unit.name}" pack for ${unit.product_ref}.`
        ),
      });
      continue;
    }
    unitsWritten += 1;
  }

  return {
    ok: errors.length === 0,
    inserted,
    updated,
    units_written: unitsWritten,
    stock_skipped: stockSkipped,
    failed: errors.length,
    errors: errors.slice(0, 50),
  };
}
