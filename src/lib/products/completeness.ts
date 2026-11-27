/**
 * What a product record needs, and what it is missing.
 * ─────────────────────────────────────────────────────────────────────────────
 * One set of rules behind every "incomplete" flag: the Products list, its
 * summary panel, the fix-up window, the product form's save check and the
 * reports. Three levels, kept deliberately apart:
 *
 *   critical     Money depends on it. A missing selling price means the item
 *                can't be sold; a missing cost price means profit and stock
 *                value can't be worked out; cost above price is a loss on
 *                every sale; negative stock is a counting gap. Figures that
 *                depend on these are left out of totals and flagged, never
 *                treated as zero.
 *
 *   recommended  Reports are weaker without it: no category puts sales in
 *                "Uncategorised".
 *
 *   optional     Description, picture, tax rate. Never flagged.
 *
 * A cost or price of 0 counts as missing: the database stores 0 when nothing
 * was entered, and no real product costs nothing.
 */

export type IssueSeverity = "critical" | "recommended";

export type IssueKey =
  | "no_price"
  | "no_cost"
  | "cost_above_price"
  | "negative_stock"
  | "no_category";

export type ProductIssue = {
  key: IssueKey;
  severity: IssueSeverity;
  /** The form field to fix it in. */
  field: "base_price" | "cost_price" | "category_id" | "stock";
  /** Short, for badges: "No cost price". */
  label: string;
  /** What it breaks, for the summary and the form. */
  impact: string;
};

export const ISSUES: Record<IssueKey, Omit<ProductIssue, "key">> = {
  no_price: {
    severity: "critical",
    field: "base_price",
    label: "No selling price",
    impact: "Can't be sold at the till, and its stock has no retail value.",
  },
  no_cost: {
    severity: "critical",
    field: "cost_price",
    label: "No cost price",
    impact: "Profit and stock value can't be worked out, so it's left out of them.",
  },
  cost_above_price: {
    severity: "critical",
    field: "base_price",
    label: "Costs more than it sells for",
    impact: "Every sale loses money. Check the cost and selling price.",
  },
  negative_stock: {
    severity: "critical",
    field: "stock",
    label: "Stock below zero",
    impact: "More was sold than was recorded in stock. Count it and correct the stock.",
  },
  no_category: {
    severity: "recommended",
    field: "category_id",
    label: "No category",
    impact: "Its sales show as Uncategorised in reports.",
  },

};

export const ISSUE_ORDER: IssueKey[] = [
  "no_price",
  "no_cost",
  "cost_above_price",
  "negative_stock",
  "no_category",
];

export type CompletenessInput = {
  base_price?: number | string | null;
  cost_price?: number | string | null;
  category_id?: string | null;
  track_inventory?: boolean | null;
};

export type StockInput = { quantity: number; reorderPoint: number } | null | undefined;

const num = (v: number | string | null | undefined) => {
  const n = typeof v === "string" ? parseFloat(v) : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export function productIssues(p: CompletenessInput, stock?: StockInput): ProductIssue[] {
  const price = num(p.base_price);
  const cost = num(p.cost_price);
  const keys: IssueKey[] = [];
  if (price <= 0) keys.push("no_price");
  if (cost <= 0) keys.push("no_cost");
  if (price > 0 && cost > 0 && cost > price) keys.push("cost_above_price");
  if (p.track_inventory !== false && stock && stock.quantity < 0) keys.push("negative_stock");
  if (!p.category_id) keys.push("no_category");
  return keys.map((key) => ({ key, ...ISSUES[key] }));
}

export const hasCritical = (issues: ProductIssue[]) => issues.some((i) => i.severity === "critical");

/** Counts per issue across a list, for the summary panel. */
export function issueCounts(lists: ProductIssue[][]): {
  byKey: Record<IssueKey, number>;
  products: number;
  critical: number;
} {
  const byKey = Object.fromEntries(ISSUE_ORDER.map((k) => [k, 0])) as Record<IssueKey, number>;
  let products = 0;
  let critical = 0;
  for (const issues of lists) {
    if (issues.length) products += 1;
    if (hasCritical(issues)) critical += 1;
    for (const i of issues) byKey[i.key] += 1;
  }
  return { byKey, products, critical };
}
