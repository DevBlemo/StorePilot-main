"use client";

import { db, type LocalProductUnit } from "@/lib/offline/db";
import { createClient } from "@/lib/supabase/client";

/**
 * Pull a fresh product/customer snapshot down to IndexedDB.
 *
 * Called once when a cashier punches in (terminal mounts). Best-effort: if
 * the network is unavailable we keep whatever's already cached. Stale data
 * is acceptable on the till — prices on past records reflect the moment of
 * sale and the server still re-validates everything when the queued order
 * replays.
 *
 * Products are branch-scoped (00041), so only that branch's catalog is
 * preloaded — the till never shows another branch's items. Customers
 * are still org-scoped (any customer can shop at any branch).
 */
export async function preloadOfflineCache(
  orgId: string,
  branchId: string
): Promise<void> {
  if (!orgId || !branchId) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;

  const supabase = createClient();
  const now = new Date().toISOString();

  // Products + categories (denormalised) for fast offline search.
  const { data: products, error: productsErr } = await supabase
    .from("products")
    .select(
      "id, org_id, name, category_id, base_price, cost_price, tax_rate, unit, track_inventory, track_expiry, is_active, is_favorite, image_url, display_color, display_shape, metadata, categories(name)"
    )
    .eq("org_id", orgId)
    .eq("branch_id", branchId)
    .eq("is_active", true);

  // Pack sizes for the same catalogue. Fetched separately rather than as a
  // nested select so a failure here degrades to "products cache fine, packs
  // missing" instead of losing the whole offline catalogue — a till that can
  // only sell in the base unit still sells.
  const unitsByProduct = new Map<string, LocalProductUnit[]>();
  if (!productsErr && products) {
    const { data: unitRows } = await supabase
      .from("product_units")
      .select(
        "product_id, code, name, factor, price, is_stock_unit, is_default_sale_unit, is_sellable, sort_order"
      )
      .eq("org_id", orgId)
      .eq("is_active", true)
      .in(
        "product_id",
        (products as { id: string }[]).map((p) => p.id)
      );

    for (const row of (unitRows ?? []) as (LocalProductUnit & {
      product_id: string;
    })[]) {
      const list = unitsByProduct.get(row.product_id) ?? [];
      list.push({
        code: row.code,
        name: row.name,
        factor: Number(row.factor),
        price: row.price === null ? null : Number(row.price),
        is_stock_unit: row.is_stock_unit,
        is_default_sale_unit: row.is_default_sale_unit,
        is_sellable: row.is_sellable,
        sort_order: row.sort_order,
      });
      unitsByProduct.set(row.product_id, list);
    }
  }

  if (!productsErr && products) {
    type ProductRow = {
      id: string;
      org_id: string;
      name: string;
      category_id: string | null;
      base_price: number;
      cost_price: number | null;
      tax_rate: number;
      unit: string;
      track_inventory: boolean;
      track_expiry: boolean;
      is_active: boolean;
      is_favorite: boolean;
      image_url: string | null;
      display_color: string | null;
      display_shape: string | null;
      metadata: Record<string, unknown> | null;
      categories: { name: string }[] | { name: string } | null;
    };
    await db.products.bulkPut(
      (products as unknown as ProductRow[]).map((p) => {
        const categoryName = Array.isArray(p.categories)
          ? p.categories[0]?.name
          : p.categories?.name;
        return {
          id: p.id,
          org_id: p.org_id,
          name: p.name,
          category_id: p.category_id ?? undefined,
          category_name: categoryName ?? undefined,
          base_price: p.base_price,
          cost_price: p.cost_price ?? undefined,
          tax_rate: p.tax_rate,
          unit_of_measure: p.unit,
          track_inventory: p.track_inventory,
          track_expiry: p.track_expiry,
          is_active: p.is_active,
          is_favorite: p.is_favorite,
          image_url: p.image_url ?? undefined,
          display_color: p.display_color ?? undefined,
          display_shape: p.display_shape ?? undefined,
          metadata: p.metadata ?? undefined,
          units: unitsByProduct.get(p.id),
          last_synced_at: now,
        };
      })
    );
  }

  // Customers — needed so the cashier can attach a customer to an offline sale.
  const { data: customers, error: customersErr } = await supabase
    .from("customers")
    .select(
      "id, org_id, name, phone, email, loyalty_points, loyalty_tier, outstanding_balance, credit_limit"
    )
    .eq("org_id", orgId);

  if (!customersErr && customers) {
    type CustomerRow = {
      id: string;
      org_id: string;
      name: string;
      phone: string | null;
      email: string | null;
      loyalty_points: number;
      loyalty_tier: string;
      outstanding_balance: number;
      credit_limit: number;
    };
    await db.customers.bulkPut(
      (customers as CustomerRow[]).map((c) => ({
        id: c.id,
        org_id: c.org_id,
        name: c.name,
        phone: c.phone ?? undefined,
        email: c.email ?? undefined,
        loyalty_points: c.loyalty_points,
        loyalty_tier: c.loyalty_tier,
        outstanding_balance: c.outstanding_balance,
        credit_limit: c.credit_limit,
        last_synced_at: now,
      }))
    );
  }
}
