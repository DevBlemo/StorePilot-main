/**
 * Turning a mapped sheet into draft sales.
 *
 * Pure and shared: the dialog runs this to show the user exactly what will be
 * created and to slice the work into batches, and the server re-runs nothing
 * of it — it receives the drafts and re-derives every figure that reaches the
 * ledger from the catalogue. Anything here is for the user's understanding,
 * not the books'.
 */

import type { PaymentMethod } from "@/types/database";
import type { Cell } from "./coerce";
import {
  coerceDate,
  coerceNumber,
  coercePaymentMethod,
  coerceText,
  detectDateOrder,
  parseQuantityPrice,
  type DateOrder,
} from "./coerce";
import type { ColumnMapping, SaleFieldKey } from "./fields";

export type DraftLine = {
  /** Exactly as written in the sheet — resolved to a product on the server. */
  product_ref: string;
  quantity: number;
  /** Per-unit price from the sheet. Null falls back to the catalogue price. */
  unit_price: number | null;
  discount_amount: number | null;
  /**
   * Reference figures carried over from the sheet. Neither is added to the
   * sale: they are recorded against the line so the history keeps what the
   * book said, and profit additionally gives the cost basis for a product
   * the import creates.
   */
  profit: number | null;
  expense: number | null;
};

export type DraftSale = {
  /** Receipt number, or a synthetic key when the sheet has none. */
  ref: string;
  /** Sheet rows that fed this sale, for error reporting. */
  rows: number[];
  /** ISO instant, or null for "now". */
  occurred_at: string | null;
  payment_method: PaymentMethod | null;
  customer: string | null;
  notes: string | null;
  lines: DraftLine[];
  /**
   * What makes this sale *this sale*, so importing the same one twice can be
   * refused. Derived from the sale's own content — receipt, instant, and the
   * products, quantities and prices on its lines — never from the file it
   * arrived in.
   *
   * That distinction is the whole design. A file hash would be simpler and
   * would be wrong: the common flow is to import a thousand rows, have fifty
   * rejected, fix those fifty in the sheet, and upload the whole thing again.
   * Keyed on the file, the 950 that already landed would all import a second
   * time. Keyed on content, they are recognised and skipped, and only the
   * fifty that changed come through.
   *
   * See `saleSignature` for how genuinely-repeated identical sales are kept
   * distinct.
   */
  dedupe_key: string;
};

export type RowProblem = {
  row: number;
  message: string;
};

export type BuildResult = {
  sales: DraftSale[];
  /** Rows dropped that looked like they were meant to be data. Reported. */
  skipped: RowProblem[];
  /**
   * Rows recognised as part of the sheet's furniture rather than its data —
   * section headings, running subtotals, month totals. Counted rather than
   * listed: they are supposed to be passed over, so listing each one as a
   * failure would bury the rows that genuinely need attention.
   */
  ignored: number;
  /** Which way ambiguous d/m dates were read. Surfaced so it can be checked. */
  dateOrder: DateOrder;
  /** Distinct product names seen, for catalogue matching. */
  productRefs: string[];
};

/**
 * Columns whose value is written once and understood to apply to the rows
 * beneath it, until the next one appears. A day's takings are typically
 * entered with the date on the first line only, and the same goes for a
 * receipt number or a customer spanning several item lines.
 */
const FILL_DOWN_FIELDS: SaleFieldKey[] = [
  "sale_date",
  "receipt_no",
  "customer",
  "payment_method",
];

/** Words that mark a row as a running total rather than a sale. */
const SUMMARY_WORDS =
  /\b(total|totals|subtotal|sub total|sum|balance|grand|overall|takings)\b/i;

function nonEmptyCount(row: Cell[]): number {
  return row.filter(
    (c) => c !== null && c !== undefined && String(c).trim() !== ""
  ).length;
}

/**
 * Is this row the sheet's furniture rather than a sale?
 *
 * Hand-kept books interleave section headings and running totals with the
 * data. They carry no product, so they can never import, and treating each
 * one as an error would drown the real problems.
 */
function looksLikeSummaryRow(row: Cell[]): boolean {
  const filled = nonEmptyCount(row);
  // A heading or a lone subtotal figure occupies one or two cells on a sheet
  // whose data rows fill five or more.
  if (filled > 0 && filled <= 2) return true;

  const text = row
    .map((c) => (c === null || c === undefined ? "" : String(c)))
    .join(" ");
  return SUMMARY_WORDS.test(text);
}

/**
 * Carry group-level columns down into the blank cells beneath them.
 *
 * Done on a copy: the original parse stays intact so the mapping preview
 * keeps showing the user their own sheet rather than our interpretation of
 * it. Summary rows are stepped over rather than inheriting, so a subtotal
 * line cannot become the source of a date for the rows after it.
 */
function fillDownColumns(rows: Cell[][], mapping: ColumnMapping): Cell[][] {
  const columns: number[] = [];
  for (const [col, key] of Object.entries(mapping)) {
    if (key && FILL_DOWN_FIELDS.includes(key)) columns.push(Number(col));
  }
  if (!columns.length) return rows;

  const filled = rows.map((r) => [...r]);
  const lastSeen = new Map<number, Cell>();

  for (const row of filled) {
    // Only blank rows are stepped over. Deliberately not the summary test:
    // that one leans on keywords, and a data row whose product happened to
    // contain one would stop inheriting its date and land under today's
    // takings instead of its own.
    if (isBlankRow(row)) continue;
    for (const col of columns) {
      const value = row[col];
      const isEmpty = value === null || value === undefined || String(value).trim() === "";
      if (!isEmpty) lastSeen.set(col, value);
      else if (lastSeen.has(col)) row[col] = lastSeen.get(col) ?? null;
    }
  }

  return filled;
}

function cellFor(
  row: Cell[],
  mapping: ColumnMapping,
  key: SaleFieldKey
): Cell {
  for (const [col, mapped] of Object.entries(mapping)) {
    if (mapped === key) return row[Number(col)] ?? null;
  }
  return null;
}

/** True when every cell in the row is blank — trailing sheet padding. */
function isBlankRow(row: Cell[]): boolean {
  return row.every(
    (c) => c === null || c === undefined || String(c).trim() === ""
  );
}

/**
 * Build draft sales from parsed rows.
 *
 * @param rows       Body rows only — the header row must already be removed.
 * @param mapping    Column index → system field.
 * @param firstRowNo Sheet row number of `rows[0]`, so problems can name the
 *                   row the user sees in Excel rather than an array index.
 */
export function buildDraftSales(
  rows: Cell[][],
  mapping: ColumnMapping,
  firstRowNo = 2,
  options: { fillDown?: boolean } = {}
): BuildResult {
  const skipped: RowProblem[] = [];
  let ignored = 0;

  const source = options.fillDown === false ? rows : fillDownColumns(rows, mapping);

  // The whole date column votes on d/m vs m/d before any row is read, so one
  // ambiguous row cannot be interpreted differently from its neighbours.
  const dateCells = source.map((r) => cellFor(r, mapping, "sale_date"));
  const dateOrder = detectDateOrder(dateCells);

  type Parsed = {
    rowNo: number;
    product: string;
    quantity: number;
    unit_price: number | null;
    discount_amount: number | null;
    occurred_at: string | null;
    payment_method: PaymentMethod | null;
    customer: string | null;
    receipt_no: string | null;
    notes: string | null;
    profit: number | null;
    expense: number | null;
  };

  const parsed: Parsed[] = [];

  source.forEach((row, i) => {
    const rowNo = firstRowNo + i;
    if (isBlankRow(row)) return;

    const product = coerceText(cellFor(row, mapping, "product"));
    if (!product) {
      // Headings and running totals are meant to be passed over; only a row
      // that looks like it was trying to be a sale is worth reporting. A
      // value in a column the user named as a running total settles it
      // outright — that is what the row is for.
      const carriesTotal = coerceText(cellFor(row, mapping, "monthly_total")) !== null;
      if (carriesTotal || looksLikeSummaryRow(row)) ignored += 1;
      else skipped.push({ row: rowNo, message: "No product named in this row." });
      return;
    }

    // A price cell may carry the quantity with it — "1x 130", "2 × 250".
    const priceCell = cellFor(row, mapping, "unit_price");
    const composite = parseQuantityPrice(priceCell);

    // Quantity defaults to 1: plenty of sheets list one line per item sold
    // and carry no quantity column at all. An explicit column wins over the
    // one embedded in a composite price, which is only a fallback.
    const rawQty = coerceNumber(cellFor(row, mapping, "quantity"));
    const quantity = rawQty ?? composite?.quantity ?? 1;
    if (!Number.isFinite(quantity) || quantity <= 0) {
      skipped.push({
        row: rowNo,
        message: `Quantity "${String(cellFor(row, mapping, "quantity"))}" isn't a positive number.`,
      });
      return;
    }

    const discount = coerceNumber(cellFor(row, mapping, "discount_amount"));
    let unitPrice = composite ? composite.unitPrice : coerceNumber(priceCell);
    const total = coerceNumber(cellFor(row, mapping, "total_amount"));

    // A price column we could not read at all, on a row that named a product,
    // is worth saying so rather than quietly falling back to the catalogue.
    if (unitPrice === null && total === null && priceCell !== null && String(priceCell).trim() !== "") {
      skipped.push({
        row: rowNo,
        message: `Couldn't read a price from "${String(priceCell)}".`,
      });
      return;
    }

    // A sheet that carries only a line total still knows the unit price —
    // it is the total spread back over the quantity.
    if (unitPrice === null && total !== null) {
      unitPrice = (total + (discount ?? 0)) / quantity;
    }

    if (unitPrice !== null && unitPrice < 0) {
      skipped.push({ row: rowNo, message: "Price is negative." });
      return;
    }

    const when = coerceDate(cellFor(row, mapping, "sale_date"), dateOrder);

    parsed.push({
      rowNo,
      product,
      quantity,
      unit_price: unitPrice,
      discount_amount: discount !== null && discount > 0 ? discount : null,
      occurred_at: when ? when.toISOString() : null,
      payment_method: coercePaymentMethod(cellFor(row, mapping, "payment_method")),
      customer: coerceText(cellFor(row, mapping, "customer")),
      receipt_no: coerceText(cellFor(row, mapping, "receipt_no")),
      notes: coerceText(cellFor(row, mapping, "notes")),
      profit: coerceNumber(cellFor(row, mapping, "profit")),
      expense: coerceNumber(cellFor(row, mapping, "expense")),
    });
  });

  // Group by receipt number when the sheet has one, so a five-line receipt
  // becomes one sale with five items rather than five separate sales. Rows
  // without a number stand alone.
  const groups = new Map<string, Parsed[]>();
  parsed.forEach((p, index) => {
    const key = p.receipt_no
      ? `receipt:${p.receipt_no.toLowerCase()}`
      : `row:${index}`;
    const bucket = groups.get(key);
    if (bucket) bucket.push(p);
    else groups.set(key, [p]);
  });

  const sales: DraftSale[] = [];
  for (const [key, members] of groups) {
    // dedupe_key is filled in below, once every sale is known — it needs to
    // count how many identical sales the file holds.
    const first = members[0];
    // A grouped receipt takes the earliest stamp any of its rows carries;
    // its lines are the same transaction and must share one instant.
    const occurred = members
      .map((m) => m.occurred_at)
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;

    sales.push({
      ref: first.receipt_no ?? key,
      rows: members.map((m) => m.rowNo),
      occurred_at: occurred,
      payment_method: members.find((m) => m.payment_method)?.payment_method ?? null,
      customer: members.find((m) => m.customer)?.customer ?? null,
      notes: members.map((m) => m.notes).filter(Boolean).join(" · ") || null,
      lines: members.map((m) => ({
        product_ref: m.product,
        quantity: m.quantity,
        unit_price: m.unit_price,
        discount_amount: m.discount_amount,
        profit: m.profit,
        expense: m.expense,
      })),
      dedupe_key: "",
    });
  }

  assignDedupeKeys(sales);

  const productRefs = [...new Set(parsed.map((p) => p.product))];

  return { sales, skipped, ignored, dateOrder, productRefs };
}

/** Comparison form for a product name inside a dedupe key. */
function normaliseForKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The content that identifies a sale, independent of where it sat in the file.
 *
 * Lines are sorted, so re-ordering the rows of a receipt does not make it look
 * like a different sale. The customer and notes are left out: correcting a
 * spelling should not turn an already-imported sale into a new one.
 */
function saleSignature(sale: DraftSale): string {
  const lines = sale.lines
    .map((l) =>
      [
        normaliseForKey(l.product_ref),
        l.quantity,
        l.unit_price ?? "",
        l.discount_amount ?? 0,
      ].join("*")
    )
    .sort()
    .join(";");

  // A synthetic "row:N" ref says the sheet had no receipt number; including it
  // would tie the key to the row's position, and inserting a line at the top
  // of the sheet would then re-import everything below it.
  const receipt = sale.ref.startsWith("row:") ? "" : normaliseForKey(sale.ref);
  return [receipt, sale.occurred_at ?? "", lines].join("|");
}

/**
 * Give every sale a key, disambiguating identical ones by how many have been
 * seen already.
 *
 * A shop can legitimately sell the same item at the same price twice in one
 * day with no receipt numbers to tell the two apart. Those must both import.
 * Numbering them means the first is `…#0` and the second `…#1`, so both land
 * the first time and neither lands twice — and on a re-upload the same two
 * rows produce the same two keys.
 */
function assignDedupeKeys(sales: DraftSale[]): void {
  const seen = new Map<string, number>();
  for (const sale of sales) {
    const signature = saleSignature(sale);
    const occurrence = seen.get(signature) ?? 0;
    seen.set(signature, occurrence + 1);
    sale.dedupe_key = `${signature}#${occurrence}`;
  }
}

/** Split sales into batches so one import is many short requests. */
export function batchSales(sales: DraftSale[], size: number): DraftSale[][] {
  const batches: DraftSale[][] = [];
  for (let i = 0; i < sales.length; i += size) {
    batches.push(sales.slice(i, i + size));
  }
  return batches;
}
