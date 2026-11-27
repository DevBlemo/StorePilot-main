/**
 * Reading a filled-in product template back.
 *
 * Pure and client-side: the dialog runs this on the parsed workbook so every
 * problem is named — with its sheet and row number — before anything is sent.
 * A catalogue migration that fails halfway through leaves a shop with a
 * half-built catalogue, so the cheapest place to catch a bad row is here,
 * where fixing it costs a scroll rather than a cleanup.
 *
 * Nothing here is trusted by the server. `importProductsAction` re-validates
 * everything it writes; this exists to make the errors legible, not to be the
 * gate.
 */

import { productNameKey } from "@/lib/products/identity";
import {
  columnKey,
  LEGACY_HEADER_ALIASES,
  LEGACY_TAX_FRACTION_KEY,
  normaliseHeader,
  PRODUCT_COLUMNS,
  UNIT_COLUMNS,
} from "./columns";

/** What a spreadsheet cell can arrive as. */
export type Cell = string | number | boolean | Date | null | undefined;

export type ProductDraft = {
  /** 1-based row in the sheet, so an error can name what the user sees. */
  row: number;
  name: string;
  category: string | null;
  description: string | null;
  /** null = missing from the sheet. Created at 0 and flagged "no price";
      on a re-import an existing product keeps the price it has. */
  base_price: number | null;
  cost_price: number | null;
  /** Stored as a FRACTION, converted from the sheet's percentage. */
  tax_rate: number | null;
  /** null = missing; created as "each", left alone on a re-import. */
  unit: string | null;
  track_inventory: boolean;
  track_expiry: boolean;
  opening_stock: number | null;
  reorder_point: number | null;
  reorder_qty: number | null;
};

export type UnitDraft = {
  row: number;
  /** Product name, exactly as written, resolved against the catalogue later. */
  product_ref: string;
  name: string;
  factor: number;
  price: number | null;
  is_stock_unit: boolean;
  is_default_sale_unit: boolean;
  is_sellable: boolean;
};

export type RowProblem = {
  sheet: "Products" | "Units";
  row: number;
  message: string;
  /**
   * "error" stops the import — only for a file that can't be read as a
   * product sheet at all. "warning" means the row was imported with the gap
   * left blank (or skipped, when it says so), to be finished later.
   */
  severity: "error" | "warning";
};

export type ParseResult = {
  products: ProductDraft[];
  units: UnitDraft[];
  errors: RowProblem[];
};

/* ── Cell coercion ───────────────────────────────────────────────────── */

function text(cell: Cell): string | null {
  if (cell === null || cell === undefined) return null;
  if (cell instanceof Date) return cell.toISOString();
  const s = String(cell).trim();
  return s === "" ? null : s;
}

/**
 * Read a number the way a spreadsheet writes one: currency symbols, thousands
 * separators and stray spaces all removed first. Returns undefined for an
 * empty cell and null for something that isn't a number at all, so "missing"
 * and "wrong" can be reported differently.
 */
function num(cell: Cell): number | null | undefined {
  if (cell === null || cell === undefined || cell === "") return undefined;
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  const cleaned = String(cell)
    .replace(/[₵$£€¥₦]/g, "")
    .replace(/[, ]/g, "")
    .replace(/\b(ghs|usd|gbp|eur|ngn)\b/gi, "")
    .trim();
  if (cleaned === "") return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const TRUE_WORDS = new Set(["yes", "y", "true", "1", "t", "on", "tracked"]);
const FALSE_WORDS = new Set(["no", "n", "false", "0", "f", "off", "untracked"]);

/** Yes/No as people actually write it. undefined = blank, null = unreadable. */
function bool(cell: Cell): boolean | null | undefined {
  if (cell === null || cell === undefined || cell === "") return undefined;
  if (typeof cell === "boolean") return cell;
  const s = String(cell).trim().toLowerCase();
  if (s === "") return undefined;
  if (TRUE_WORDS.has(s)) return true;
  if (FALSE_WORDS.has(s)) return false;
  return null;
}

/* ── Header mapping ──────────────────────────────────────────────────── */

/**
 * Map each column index to a canonical key.
 *
 * Matches the template's own headers first, then the older snake_case
 * spellings. `tax_rate` is routed to a separate key because the old column
 * held a fraction and the new one holds a percentage — reading one under the
 * other's scale would silently change every price on the shelf.
 */
export function mapHeaders(headers: string[]): Record<number, string> {
  const known = new Map<string, string>();
  for (const spec of [...PRODUCT_COLUMNS, ...UNIT_COLUMNS]) {
    known.set(columnKey(spec), columnKey(spec));
  }

  const mapping: Record<number, string> = {};
  headers.forEach((raw, index) => {
    const normalised = normaliseHeader(raw);
    if (!normalised) return;
    if (normalised === "tax rate") {
      // Only the template's own "Tax Rate %" reaches here as "tax rate"; the
      // legacy `tax_rate` header normalises identically, so the presence of a
      // percent sign in the raw text is what separates them.
      mapping[index] = raw.includes("%") ? "tax rate" : LEGACY_TAX_FRACTION_KEY;
      return;
    }
    if (known.has(normalised)) {
      mapping[index] = normalised;
      return;
    }
    const legacy = LEGACY_HEADER_ALIASES[normalised];
    if (legacy) mapping[index] = legacy;
  });
  return mapping;
}

function cellOf(row: Cell[], mapping: Record<number, string>, key: string): Cell {
  for (const [index, mapped] of Object.entries(mapping)) {
    if (mapped === key) return row[Number(index)] ?? null;
  }
  return null;
}

function hasColumn(mapping: Record<number, string>, key: string): boolean {
  return Object.values(mapping).includes(key);
}

function isBlankRow(row: Cell[]): boolean {
  return row.every((c) => c === null || c === undefined || String(c).trim() === "");
}

/* ── Products sheet ──────────────────────────────────────────────────── */

export function parseProducts(
  rows: Cell[][],
  headers: string[],
  firstRowNo = 2
): { products: ProductDraft[]; errors: RowProblem[] } {
  const mapping = mapHeaders(headers);
  const products: ProductDraft[] = [];
  const errors: RowProblem[] = [];

  // Incomplete rows are imported, not refused: a shop migrating a catalogue
  // would rather have 149 products in with a few gaps to fill than nothing
  // in until every cell is perfect. Each gap is reported as a warning and
  // left blank — never guessed — so the shop can finish it later.
  const warn = (row: number, message: string) =>
    errors.push({ sheet: "Products", row, message, severity: "warning" });

  // The one thing that still stops an import: a sheet that isn't a product
  // list at all. Without names there is nothing to create or update.
  if (!hasColumn(mapping, "name")) {
    errors.push({
      sheet: "Products",
      row: 1,
      severity: "error",
      message: "This sheet has no Name column. Start from the downloaded template.",
    });
    return { products, errors };
  }
  if (!hasColumn(mapping, "selling price") && !hasColumn(mapping, "sales value")) {
    warn(
      1,
      "No Selling Price column — every product will be imported without a price. Set prices before selling."
    );
  }

  // Within-file duplicates: the first row wins and the repeat is skipped, so
  // one product never gets two updates the user can't tell apart.
  const seenName = new Map<string, number>();

  /** A number cell: blank → null; unreadable or negative → null + warning. */
  const amount = (
    row: Cell[],
    rowNo: number,
    name: string,
    key: string,
    label: string
  ): number | null => {
    const v = num(cellOf(row, mapping, key));
    if (v === undefined) return null;
    if (v === null) {
      warn(rowNo, `${label} for "${name}" isn't a number — left blank.`);
      return null;
    }
    if (v < 0) {
      warn(rowNo, `${label} for "${name}" is negative — left blank.`);
      return null;
    }
    return v;
  };

  rows.forEach((row, i) => {
    const rowNo = firstRowNo + i;
    if (isBlankRow(row)) return;

    let name = text(cellOf(row, mapping, "name"));
    if (!name) {
      name = `Unnamed product (row ${rowNo})`;
      warn(rowNo, `No name — imported as "${name}". Rename it in Products.`);
    }

    // By name fingerprint, the same rule the catalogue uses, so "Pillow" and
    // "PILLOW " on two rows are one product here too.
    const nameKey = productNameKey(name);
    const previous = seenName.get(nameKey);
    if (previous) {
      warn(rowNo, `"${name}" is the same product as row ${previous} — this row was skipped.`);
      return;
    }
    seenName.set(nameKey, rowNo);

    let price = amount(row, rowNo, name, "selling price", "Selling price");
    let cost = amount(row, rowNo, name, "cost price", "Cost price");
    const salesValue = amount(row, rowNo, name, "sales value", "Sales Value");
    const stockValue = amount(row, rowNo, name, "stock value", "Stock Value");

    const unit = text(cellOf(row, mapping, "unit"));
    if (!unit) {
      warn(rowNo, `"${name}" has no Unit — set to "each". Change it in Products if it's sold by weight or pack.`);
    }

    // Percentage in the sheet, fraction in the database. Doing the conversion
    // here — once, in the open — is what stops 15% being stored as 1500%.
    let taxRate: number | null = null;
    const taxPercent = num(cellOf(row, mapping, "tax rate"));
    const taxFraction = num(cellOf(row, mapping, LEGACY_TAX_FRACTION_KEY));
    if (taxPercent === null || taxFraction === null) {
      warn(rowNo, `Tax rate for "${name}" isn't a number — set to no tax.`);
    } else if (taxPercent !== undefined) {
      if (taxPercent < 0 || taxPercent > 100) {
        warn(rowNo, `Tax rate for "${name}" must be 0–100 (enter 15 for 15%) — set to no tax.`);
      } else {
        taxRate = taxPercent / 100;
      }
    } else if (taxFraction !== undefined) {
      if (taxFraction < 0 || taxFraction > 1) {
        warn(rowNo, `Tax rate for "${name}" must be between 0 and 1 in this file — set to no tax.`);
      } else {
        taxRate = taxFraction;
      }
    }

    let trackStock = bool(cellOf(row, mapping, "track stock"));
    if (trackStock === null) {
      warn(rowNo, `Track Stock for "${name}" isn't Yes or No — set to Yes.`);
      trackStock = undefined;
    }
    let trackExpiry = bool(cellOf(row, mapping, "track expiry"));
    if (trackExpiry === null) {
      warn(rowNo, `Track Expiry for "${name}" isn't Yes or No — set to No.`);
      trackExpiry = undefined;
    }
    const tracked = trackStock ?? true;

    let opening = amount(row, rowNo, name, "opening stock", "Opening Stock");
    const reorderPoint = amount(row, rowNo, name, "reorder point", "Reorder Point");
    const reorderQty = amount(row, rowNo, name, "reorder quantity", "Reorder Quantity");

    if (!tracked && opening) {
      warn(rowNo, `"${name}" has opening stock but Track Stock is No — the stock figure was ignored.`);
      opening = null;
    }

    // Stock Value and Sales Value are totals over the opening stock, as shop
    // spreadsheets usually carry them. Never stored — a fixed total is wrong
    // after the first sale — they stand in for a missing unit price, or
    // cross-check a given one. A disagreement keeps the unit price.
    const qty = opening ?? 0;
    for (const v of [
      { total: salesValue, label: "Sales Value", priceLabel: "Selling Price", get: () => price, set: (n: number) => (price = n) },
      { total: stockValue, label: "Stock Value", priceLabel: "Cost Price", get: () => cost, set: (n: number) => (cost = n) },
    ]) {
      if (v.total === null) continue;
      const unitPrice = v.get();
      if (qty <= 0) {
        if (v.total !== 0 && unitPrice === null) {
          warn(rowNo, `${v.label} for "${name}" needs an Opening Stock to work out a unit price — ignored.`);
        }
        continue;
      }
      if (unitPrice === null) {
        // Prices are stored to 4 decimal places (numeric(12,4)).
        v.set(Math.round((v.total / qty) * 10000) / 10000);
        continue;
      }
      // Tolerance covers a unit price and a total each rounded to the cent.
      const expected = unitPrice * qty;
      if (Math.abs(expected - v.total) > 0.01 + qty * 0.005) {
        warn(
          rowNo,
          `${v.label} for "${name}" is ${v.total.toFixed(2)}, but ${qty} × ${unitPrice} (${v.priceLabel}) is ${expected.toFixed(2)} — kept the ${v.priceLabel}.`
        );
      }
    }

    if (price === null) {
      warn(rowNo, `"${name}" has no selling price — imported without one. Set it in Products before selling.`);
    }

    products.push({
      row: rowNo,
      name,
      category: text(cellOf(row, mapping, "category")),
      description: text(cellOf(row, mapping, "description")),
      base_price: price,
      cost_price: cost,
      tax_rate: taxRate,
      unit: unit ?? null,
      track_inventory: tracked,
      track_expiry: trackExpiry ?? false,
      opening_stock: opening,
      reorder_point: reorderPoint,
      reorder_qty: reorderQty,
    });
  });

  return { products, errors };
}

/* ── Units sheet ─────────────────────────────────────────────────────── */

export function parseUnits(
  rows: Cell[][],
  headers: string[],
  knownProducts: ProductDraft[],
  firstRowNo = 2
): { units: UnitDraft[]; errors: RowProblem[] } {
  const mapping = mapHeaders(headers);
  const units: UnitDraft[] = [];
  const errors: RowProblem[] = [];
  // A pack row with a problem is skipped, not fatal — the products still
  // import, and the pack size can be added later from the product page.
  const fail = (row: number, message: string) =>
    errors.push({
      sheet: "Units",
      row,
      message: `${message.replace(/\.$/, "")} — pack size skipped.`,
      severity: "warning",
    });

  if (!hasColumn(mapping, "product name")) {
    return { units, errors };
  }

  // A pack has to attach to a product on the Products sheet. Matching here
  // means "you spelled the name differently" is a row number rather than a
  // unit silently attached to nothing.
  const refs = new Map<string, ProductDraft>();
  for (const p of knownProducts) {
    refs.set(p.name.toLowerCase(), p);
  }

  const stockUnitFor = new Map<string, number>();
  const defaultUnitFor = new Map<string, number>();
  const seenUnitName = new Set<string>();

  rows.forEach((row, i) => {
    const rowNo = firstRowNo + i;
    if (isBlankRow(row)) return;

    const ref = text(cellOf(row, mapping, "product name"));
    if (!ref) {
      fail(rowNo, "Product Name is required.");
      return;
    }
    const product = refs.get(ref.toLowerCase());
    // The template's example pack row (template.ts EXAMPLE_PRODUCT_NAME), left
    // in after its product row was deleted. Not imported from here to keep
    // the Excel writer out of this module's bundle.
    if (!product && ref.toLowerCase() === "paracetamol 500mg") {
      errors.push({
        sheet: "Units",
        row: rowNo,
        message: "The template's example pack row — skipped.",
        severity: "warning",
      });
      return;
    }
    if (!product) {
      fail(
        rowNo,
        `No product on the Products sheet matches "${ref}". Check the spelling, or add it there first.`
      );
      return;
    }

    const unitName = text(cellOf(row, mapping, "unit name"));
    if (!unitName) {
      fail(rowNo, `Unit Name is required (e.g. Box).`);
      return;
    }

    const factor = num(cellOf(row, mapping, "contains"));
    if (factor === undefined) {
      fail(rowNo, `"${unitName}" needs a Contains figure — how many ${product.unit ?? "each"} are inside.`);
      return;
    }
    if (factor === null) {
      fail(rowNo, `Contains for "${unitName}" must be a number.`);
      return;
    }
    if (!(factor > 1)) {
      fail(
        rowNo,
        `Contains for "${unitName}" must be more than 1 — the base unit "${product.unit ?? "each"}" is already on the Products sheet.`
      );
      return;
    }

    const key = `${product.name.toLowerCase()}|${unitName.toLowerCase()}`;
    if (seenUnitName.has(key)) {
      fail(rowNo, `"${product.name}" already has a unit called "${unitName}".`);
      return;
    }
    seenUnitName.add(key);

    const price = num(cellOf(row, mapping, "price"));
    if (price === null) {
      fail(rowNo, `Price for "${unitName}" must be a number, or blank to work it out.`);
      return;
    }
    if (price !== undefined && price < 0) {
      fail(rowNo, `Price for "${unitName}" cannot be negative.`);
      return;
    }

    const stockUnit = bool(cellOf(row, mapping, "show stock in this unit"));
    const defaultUnit = bool(cellOf(row, mapping, "default at till"));
    const sellable = bool(cellOf(row, mapping, "sellable"));
    for (const [value, label] of [
      [stockUnit, "Show Stock In This Unit"],
      [defaultUnit, "Default At Till"],
      [sellable, "Sellable"],
    ] as const) {
      if (value === null) {
        fail(rowNo, `${label} for "${unitName}" must be Yes or No.`);
        return;
      }
    }

    const productKey = product.name.toLowerCase();
    // The schema allows at most one of each per product; catching it here
    // names both rows instead of letting the second silently win.
    if (stockUnit) {
      const previous = stockUnitFor.get(productKey);
      if (previous) {
        fail(
          rowNo,
          `"${product.name}" already shows stock in another unit on row ${previous}. Only one can.`
        );
        return;
      }
      stockUnitFor.set(productKey, rowNo);
    }
    if (defaultUnit) {
      const previous = defaultUnitFor.get(productKey);
      if (previous) {
        fail(
          rowNo,
          `"${product.name}" already has a default till unit on row ${previous}. Only one can.`
        );
        return;
      }
      defaultUnitFor.set(productKey, rowNo);
    }

    const isSellable = sellable ?? true;
    if (defaultUnit && !isSellable) {
      fail(
        rowNo,
        `"${unitName}" can't be the default at the till while Sellable is No.`
      );
      return;
    }

    units.push({
      row: rowNo,
      product_ref: ref,
      name: unitName,
      factor,
      price: price === undefined ? null : price,
      is_stock_unit: stockUnit ?? false,
      is_default_sale_unit: defaultUnit ?? false,
      is_sellable: isSellable,
    });
  });

  return { units, errors };
}
