/**
 * The product import template — its columns, and what each one means.
 * ─────────────────────────────────────────────────────────────────────────────
 * One spec, read by three things: the workbook generator, the parser that
 * reads a filled-in sheet back, and the Instructions sheet that explains it.
 * They cannot drift apart because there is only one of them.
 *
 * WHAT THE TEMPLATE HAS TO GET RIGHT
 *
 * The catalogue is not one table. A product spans `products` (identity and
 * price), `inventory` (stock at a branch), `categories` (created on demand)
 * and `product_units` (larger packs layered on top). The old CSV import only
 * ever wrote the first of those: every imported product landed with zero
 * stock, the default reorder point, and no way to describe a box of twelve.
 * For a shop migrating a real catalogue that is most of the work left undone.
 *
 * THE INVARIANT EVERYTHING HANGS ON (migration 00080)
 *
 *   `Unit` names the BASE unit — the smallest thing the shop counts.
 *   `Selling Price` prices ONE base unit.
 *   `Opening Stock` and `Reorder Point` COUNT base units.
 *   Rows on the Units sheet are strictly LARGER units layered on top, each
 *   carrying how many base units it contains.
 *
 * Get that wrong and a pharmacy's stock figures are out by a factor of
 * twelve, so it is stated on the sheet itself, not just here.
 */

export type ColumnSpec = {
  /** The header written into the sheet. `{currency}` is substituted. */
  header: string;
  required: boolean;
  width: number;
  /** Value used in the single worked example row. */
  example: string | number | null;
  /** Shown in the Instructions sheet. */
  guidance: string;
};

/* ── Sheet 1: Products ───────────────────────────────────────────────── */

export const PRODUCT_COLUMNS: readonly ColumnSpec[] = [
  {
    header: "Name",
    required: true,
    width: 34,
    example: "Paracetamol 500mg",
    guidance:
      "What the product is called. Shown at the till and on receipts. Used to match an existing product, so keep it the same if you import more than once.",
  },
  {
    header: "Category",
    required: false,
    width: 18,
    example: "Pain Relief",
    guidance:
      "Any name you like — categories that don't exist yet are created automatically for this branch.",
  },
  {
    header: "Description",
    required: false,
    width: 30,
    example: "Pack of 12 strips",
    guidance: "Optional free text kept against the product.",
  },
  {
    header: "Selling Price ({currency})",
    required: true,
    width: 18,
    example: 1.5,
    guidance:
      "Price of ONE unit of the Unit column below. If you sell by the packet, this is the price of one packet — not the price of a box. If you leave it blank it is worked out from Sales Value ÷ Opening Stock when those are filled in; otherwise the product is imported without a price, flagged on the Products page, and can't be sold until you set one.",
  },
  {
    header: "Cost Price ({currency})",
    required: false,
    width: 18,
    example: 0.9,
    guidance:
      "What one unit costs you. Optional, but without it profit reports show every sale as pure margin.",
  },
  {
    header: "Tax Rate %",
    required: false,
    width: 12,
    example: 0,
    guidance:
      "As a percentage: enter 15 for 15%, not 0.15. Leave blank or 0 for no tax.",
  },
  {
    header: "Unit",
    required: true,
    width: 12,
    example: "packet",
    guidance:
      "The SMALLEST unit you count and sell — packet, tablet, kg, litre, each. Everything else on this row counts in this unit. Larger packs go on the Units sheet.",
  },
  {
    header: "Track Stock",
    required: false,
    width: 12,
    example: "Yes",
    guidance:
      "Yes or No. Yes (the default) counts stock and warns you when it runs low. Use No for services and anything you don't count.",
  },
  {
    header: "Opening Stock",
    required: false,
    width: 14,
    example: 240,
    guidance:
      "How many you have right now, counted in the Unit above. Recorded as a stock movement so the history starts complete. Only applied when the product is NEW — re-importing never overwrites a stock figure you have since traded on.",
  },
  {
    header: "Stock Value ({currency})",
    required: false,
    width: 18,
    example: 216,
    guidance:
      "Optional. What the Opening Stock cost you in total — Opening Stock × Cost Price. Leave Cost Price blank and it is worked out from this (Stock Value ÷ Opening Stock). Fill in both and they should agree — if not, the Cost Price is kept and you get a warning. Not stored as a fixed figure: the Products page always shows the live value of the stock on hand.",
  },
  {
    header: "Sales Value ({currency})",
    required: false,
    width: 18,
    example: 360,
    guidance:
      "Optional. What the Opening Stock sells for in total — Opening Stock × Selling Price. Leave Selling Price blank and it is worked out from this (Sales Value ÷ Opening Stock). Fill in both and they should agree — if not, the Selling Price is kept and you get a warning. Not stored as a fixed figure: the Products page always shows the live value of the stock on hand.",
  },
  {
    header: "Reorder Point",
    required: false,
    width: 14,
    example: 50,
    guidance:
      "Warn me when stock falls to this level, in the Unit above. Drives the low-stock email alerts. Defaults to 10 if left blank.",
  },
  {
    header: "Reorder Quantity",
    required: false,
    width: 16,
    example: 480,
    guidance:
      "How many you usually buy when restocking, in the Unit above. A note to yourself — shown on the Inventory card next to the stock level so whoever places the order knows the usual amount. It does not trigger anything on its own. Optional.",
  },
  {
    header: "Track Expiry",
    required: false,
    width: 12,
    example: "No",
    guidance:
      "Yes or No. Turn on for goods with a shelf life so batches and expiry dates can be recorded.",
  },
];

/* ── Sheet 2: Units (optional) ───────────────────────────────────────── */

export const UNIT_COLUMNS: readonly ColumnSpec[] = [
  {
    header: "Product Name",
    required: true,
    width: 30,
    example: "Paracetamol 500mg",
    guidance:
      "Which product this pack belongs to: the exact Name from the Products sheet.",
  },
  {
    header: "Unit Name",
    required: true,
    width: 16,
    example: "Box",
    guidance:
      "What the larger pack is called — Box, Carton, Crate, Dozen. This is what the cashier picks at the till.",
  },
  {
    header: "Contains",
    required: true,
    width: 12,
    example: 12,
    guidance:
      "How many BASE units are inside one of these. A box of 12 packets is 12. Must be more than 1 — the base unit itself never goes on this sheet.",
  },
  {
    header: "Price ({currency})",
    required: false,
    width: 16,
    example: null,
    guidance:
      "Price for one whole pack. Leave blank and it is worked out for you (selling price × contains), which is what you want unless you discount the carton.",
  },
  {
    header: "Show Stock In This Unit",
    required: false,
    width: 22,
    example: "Yes",
    guidance:
      "Yes or No. Yes reads stock levels as \"5 Boxes (60 Packets)\" instead of a bare packet count. At most one unit per product.",
  },
  {
    header: "Default At Till",
    required: false,
    width: 16,
    example: "No",
    guidance:
      "Yes or No. Preselects this pack when a cashier rings the product up. At most one unit per product.",
  },
  {
    header: "Sellable",
    required: false,
    width: 12,
    example: "Yes",
    guidance:
      "Yes or No. Set No for packaging that stock arrives in but is never sold whole.",
  },
];

/** Header text with the org's currency substituted in. */
export function headersFor(
  columns: readonly ColumnSpec[],
  currency: string
): string[] {
  return columns.map((c) => c.header.replace("{currency}", currency || "GHS"));
}

/**
 * Strip a header down to a comparable form: lowercase, parenthesised text
 * removed, punctuation collapsed. "Selling Price (GHS) *" and "selling_price"
 * both land on "selling price".
 */
export function normaliseHeader(raw: string): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Canonical key for a column, independent of currency and the `*` marker. */
export function columnKey(spec: ColumnSpec): string {
  return normaliseHeader(spec.header.replace("{currency}", ""));
}

/**
 * Older header spellings that must keep working.
 *
 * The CSV template this replaces used snake_case, and shops have those files
 * saved. They still import — mapped here rather than by loosening the matcher,
 * so the mapping is something you can read rather than infer.
 *
 * `tax_rate` is the one that matters: the old column held a FRACTION (0.05 for
 * 5%) while the new one holds a percentage. They are deliberately different
 * keys so a value is never read under the wrong scale.
 */
export const LEGACY_HEADER_ALIASES: Record<string, string> = {
  name: "name",
  category: "category",
  description: "description",
  base_price: "selling price",
  "base price": "selling price",
  price: "selling price",
  "selling price": "selling price",
  cost_price: "cost price",
  "cost price": "cost price",
  unit: "unit",
  track_inventory: "track stock",
  "track inventory": "track stock",
  track_expiry: "track expiry",
  "opening stock": "opening stock",
  initial_quantity: "opening stock",
  quantity: "opening stock",
  stock: "opening stock",
  stock_value: "stock value",
  "inventory value": "stock value",
  "cost value": "stock value",
  sales_value: "sales value",
  "sale value": "sales value",
  "selling value": "sales value",
  "retail value": "sales value",
  reorder_point: "reorder point",
  reorder_qty: "reorder quantity",
  reorder_quantity: "reorder quantity",
};

/** The legacy fraction-scaled tax column, kept distinct from "Tax Rate %". */
export const LEGACY_TAX_FRACTION_KEY = "tax rate fraction";
