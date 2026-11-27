import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Product deletion safety check.
 *
 * Deleting a product row is far more destructive than it looks. Migration
 * 00063 set every foreign key pointing at `products` to ON DELETE CASCADE so
 * that a *tenant* hard-delete could cascade cleanly — which means a DELETE on
 * one product silently takes its order lines, purchase lines, transfer lines,
 * stock-take lines, recipe lines, inventory rows and stock adjustments with
 * it. Sales history for that product would simply cease to exist, and there
 * is no undo.
 *
 * So a product may only ever be removed outright if it has never been
 * touched. Everything else is archived (`is_active = false`), which keeps
 * every historical row intact.
 *
 * This module is the gate. Two rules make it trustworthy:
 *
 *   1. It probes EVERY table that references products.id. Miss one and the
 *      cascade eats real history.
 *   2. It fails closed. Any probe that errors — RLS, network, a table that
 *      doesn't exist on this deployment — marks the product as used. An
 *      inconclusive check must never read as "safe to delete".
 */

/** Every table with a FK to products.id, and how a row there reads to a user. */
const USAGE_PROBES: { table: string; column: string; label: string }[] = [
  { table: "order_items", column: "product_id", label: "sales" },
  { table: "invoice_items", column: "product_id", label: "invoices" },
  { table: "purchase_order_items", column: "product_id", label: "purchase orders" },
  { table: "transfer_order_items", column: "product_id", label: "branch transfers" },
  { table: "stock_take_items", column: "product_id", label: "stock takes" },
  { table: "stock_adjustments", column: "product_id", label: "stock movements" },
  // A recipe's product_id is the item it produces; recipe_items are its inputs.
  { table: "production_recipes", column: "product_id", label: "production recipes" },
  { table: "production_recipe_items", column: "product_id", label: "production recipes" },
];

export type ProductUsage = {
  /** True when the product must be archived rather than deleted. */
  used: boolean;
  /** Human-readable list of what it has been used for, deduped. */
  reasons: string[];
  /** Total units currently on hand across the product's inventory rows. */
  stockOnHand: number;
  /**
   * True when at least one probe failed. The caller still gets `used: true`
   * (fail-closed), but can say so rather than claiming a clean history.
   */
  inconclusive: boolean;
};

/**
 * Ask whether a product has ever been used.
 *
 * Note on inventory: a zero-quantity inventory row is NOT usage. One is
 * created for every stock-tracked product at creation time (see
 * `useCreateProduct`), so its mere existence says nothing. Only a non-zero
 * quantity counts, and it is reported separately because it is the one form
 * of "usage" the archive flow can resolve on the user's behalf.
 */
export async function checkProductUsage(
  supabase: SupabaseClient,
  productId: string
): Promise<ProductUsage> {
  const reasons = new Set<string>();
  let inconclusive = false;

  const probes = await Promise.all(
    USAGE_PROBES.map(async (probe) => {
      const { count, error } = await supabase
        .from(probe.table)
        .select("id", { count: "exact", head: true })
        .eq(probe.column, productId);
      return { probe, count: count ?? 0, error };
    })
  );

  for (const { probe, count, error } of probes) {
    if (error) {
      // Fail closed: an unanswered question is not a "no".
      inconclusive = true;
      reasons.add(probe.label);
      continue;
    }
    if (count > 0) reasons.add(probe.label);
  }

  // Stock on hand, summed across every inventory row for this product.
  const { data: invRows, error: invError } = await supabase
    .from("inventory")
    .select("quantity")
    .eq("product_id", productId);

  let stockOnHand = 0;
  if (invError) {
    inconclusive = true;
    reasons.add("inventory");
  } else {
    stockOnHand = (invRows ?? []).reduce(
      (sum, row) => sum + Number((row as { quantity: number }).quantity ?? 0),
      0
    );
  }

  return {
    used: reasons.size > 0 || inconclusive,
    reasons: [...reasons],
    stockOnHand,
    inconclusive,
  };
}

/** "sales and invoices", "sales, invoices and stock movements" */
export function describeUsage(reasons: string[]): string {
  if (reasons.length === 0) return "";
  if (reasons.length === 1) return reasons[0];
  return `${reasons.slice(0, -1).join(", ")} and ${reasons[reasons.length - 1]}`;
}
