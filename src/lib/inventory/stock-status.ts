/**
 * Stock status — the single definition of "in stock", "low" and "out".
 *
 * These three words appear on the summary cards, on every row badge, in the
 * status filter and in the printed report. They were previously re-derived
 * inline at each of those places, which is exactly the setup where a card
 * saying "3 low" and a list showing 2 rows drift apart unnoticed. One
 * function, used by all of them.
 *
 * The thresholds are unchanged from the original badge logic: at or below
 * zero is out, at or below the row's own reorder point is low.
 */

export type StockStatus = "in_stock" | "low_stock" | "out_of_stock";

/** Includes the "no filter" case, which the Products-tracked card selects. */
export type StockStatusFilter = StockStatus | "all";

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  in_stock: "In stock",
  low_stock: "Low stock",
  out_of_stock: "Out of stock",
};

export const STOCK_STATUS_FILTER_LABELS: Record<StockStatusFilter, string> = {
  all: "All products",
  ...STOCK_STATUS_LABELS,
};

/**
 * Status of one branch's stock row.
 *
 * `reorderPoint` is per-row rather than a global setting, so a product can be
 * "low" at one branch and healthy at another off the same quantity.
 */
export function stockStatusOf(
  quantity: number,
  reorderPoint: number
): StockStatus {
  if (quantity <= 0) return "out_of_stock";
  if (quantity <= reorderPoint) return "low_stock";
  return "in_stock";
}

/**
 * Status of a product summed across branches, for All Branches mode.
 *
 * Deliberately different from the single-branch rule: reorder points vary by
 * branch, so there is no meaningful org-wide threshold to compare a total
 * against. Instead a product counts as low when it is low at any branch —
 * which is the thing that actually needs acting on, and it matches what the
 * summary cards have always counted.
 */
export function aggregatedStockStatus(
  totalQuantity: number,
  lowStockBranches: number
): StockStatus {
  if (totalQuantity <= 0) return "out_of_stock";
  if (lowStockBranches > 0) return "low_stock";
  return "in_stock";
}

/** Badge variant for each status — keeps colour consistent everywhere. */
export function stockStatusVariant(
  status: StockStatus
): "success" | "warning" | "destructive" {
  switch (status) {
    case "out_of_stock":
      return "destructive";
    case "low_stock":
      return "warning";
    default:
      return "success";
  }
}
