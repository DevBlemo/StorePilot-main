import type { InventoryWithProduct } from "@/hooks/use-inventory";
import { stockStatusOf, type StockStatus } from "@/lib/inventory/stock-status";

/**
 * Stock as the till sees it: what one branch has on record per product,
 * and what needs restocking.
 *
 * The till never refuses a sale on these numbers (the shelf can hold what
 * the record doesn't); it only warns. The same figures feed the product
 * tiles, the cart warning and the Restock screen so they always agree.
 */

export type StockLevel = {
  status: StockStatus;
  /** Recorded on-hand, in base units. Can be negative on old data. */
  onHand: number;
  reorderPoint: number;
};

export type RestockRow = StockLevel & {
  productId: string;
  name: string;
  unit: string | null;
  updatedAt: string;
};

/** Base-product stock (no variant) for one branch's inventory rows. */
export function stockLevels(rows: InventoryWithProduct[] | undefined): Map<string, StockLevel> {
  const map = new Map<string, StockLevel>();
  for (const r of rows ?? []) {
    if (r.variant_id != null) continue;
    const onHand = Number(r.quantity);
    const reorderPoint = Number(r.reorder_point ?? 0);
    map.set(r.product_id, {
      onHand,
      reorderPoint,
      status: stockStatusOf(onHand, reorderPoint),
    });
  }
  return map;
}

/** Out of stock first, then lowest relative to the reorder point. */
export function restockList(rows: InventoryWithProduct[] | undefined): RestockRow[] {
  const out: RestockRow[] = [];
  for (const r of rows ?? []) {
    if (r.variant_id != null) continue;
    const onHand = Number(r.quantity);
    const reorderPoint = Number(r.reorder_point ?? 0);
    const status = stockStatusOf(onHand, reorderPoint);
    if (status === "in_stock") continue;
    out.push({
      productId: r.product_id,
      name: r.products?.name ?? "Product",
      unit: r.products?.unit ?? null,
      updatedAt: r.updated_at,
      onHand,
      reorderPoint,
      status,
    });
  }
  return out.sort((a, b) => {
    if (a.status !== b.status) return a.status === "out_of_stock" ? -1 : 1;
    const ra = a.reorderPoint > 0 ? a.onHand / a.reorderPoint : a.onHand;
    const rb = b.reorderPoint > 0 ? b.onHand / b.reorderPoint : b.onHand;
    return ra - rb || a.name.localeCompare(b.name);
  });
}

/**
 * The cart warning for a product, or null when the cart is within stock.
 * `inCart` is the cart's total for the product in base units.
 */
export function shortfallNote(level: StockLevel | undefined, inCart: number): string | null {
  if (!level || inCart <= Math.max(0, level.onHand)) return null;
  if (level.onHand <= 0) return "Out of stock on the system. Needs restocking";
  return `Only ${fmt(level.onHand)} in stock on the system. Needs restocking`;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
