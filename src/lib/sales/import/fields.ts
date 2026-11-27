/**
 * The system fields an imported sales sheet can fill, and the guesswork that
 * matches a spreadsheet's own column headings onto them.
 *
 * Pure functions with no I/O: the dialog runs them on the parsed file to
 * pre-fill the mapping, and the server re-derives nothing from them — it is
 * handed an explicit mapping, so a wrong guess is always the user's to
 * correct rather than something the import silently acts on.
 */

export type SaleFieldKey =
  | "product"
  | "quantity"
  | "unit_price"
  | "total_amount"
  | "discount_amount"
  | "sale_date"
  | "payment_method"
  | "customer"
  | "receipt_no"
  | "notes"
  | "profit"
  | "expense"
  | "monthly_total";

/**
 * What mapping a column actually does.
 *
 * Worth stating on each field rather than leaving implicit, because these
 * behave very differently and a sheet's own columns rarely announce which is
 * which:
 *
 *  - `core`      feeds the sale itself: what was sold, for how much, when.
 *  - `reference` is kept against the line but never moves the sale total.
 *    A profit column is real per-line data worth preserving; it is not extra
 *    revenue, and adding it to one would overstate the takings.
 *  - `summary`   is a figure the sheet worked out from its own rows. The
 *    system derives these itself, so they are read from the file and then
 *    deliberately not used. Naming one is what stops it being mistaken for a
 *    sale amount and counting the same money twice.
 */
export type SaleFieldKind = "core" | "reference" | "summary";

export type SaleField = {
  key: SaleFieldKey;
  label: string;
  /** Shown under the label in the mapping UI. */
  hint: string;
  kind: SaleFieldKind;
  required: boolean;
  /**
   * Header spellings seen in real exports. Compared after normalisation, so
   * case, punctuation and spacing do not need repeating here.
   */
  aliases: string[];
};

export const SALE_FIELDS: readonly SaleField[] = [
  {
    key: "product",
    label: "Product",
    hint: "Item name",
    kind: "core",
    required: true,
    aliases: [
      "product",
      "product name",
      "item",
      "item name",
      "description",
      "item description",
      "goods",
      "particulars",
      "stock item",
    ],
  },
  {
    key: "quantity",
    label: "Quantity",
    hint: "Units sold. Defaults to 1 when not mapped",
    kind: "core",
    required: false,
    aliases: [
      "quantity",
      "qty",
      "qnty",
      "units",
      "unit",
      "no of items",
      "number of items",
      "count",
      "pieces",
      "pcs",
      "volume",
    ],
  },
  {
    key: "unit_price",
    label: "Unit price",
    hint: "Selling price for one unit",
    kind: "core",
    required: false,
    aliases: [
      "unit price",
      "unitprice",
      "selling price",
      "sale price",
      "sales price",
      "price",
      "price each",
      "each",
      "rate",
      "unit cost",
      "unit rate",
      "unit amount",
      "price per unit",
    ],
  },
  {
    key: "total_amount",
    label: "Total amount",
    hint: "Line total. Derived from price × quantity when not mapped",
    kind: "core",
    required: false,
    aliases: [
      "total",
      "total amount",
      "amount",
      "line total",
      "net amount",
      "gross amount",
      "grand total",
      "subtotal",
      "sub total",
      "value",
      "total price",
      "total value",
      "revenue",
      "sales",
      "sales amount",
      "amount paid",
    ],
  },
  {
    key: "discount_amount",
    label: "Discount",
    hint: "Cash taken off the line",
    kind: "core",
    required: false,
    aliases: [
      "discount",
      "discount amount",
      "disc",
      "less discount",
      "rebate",
      "markdown",
      "allowance",
    ],
  },
  {
    key: "sale_date",
    label: "Sale date",
    hint: "When the sale happened. Defaults to today when not mapped",
    kind: "core",
    required: false,
    aliases: [
      "date",
      "sale date",
      "sales date",
      "transaction date",
      "order date",
      "date sold",
      "sold on",
      "datetime",
      "date time",
      "timestamp",
      "time",
      "day",
      "invoice date",
      "receipt date",
      "posting date",
    ],
  },
  {
    key: "payment_method",
    label: "Payment method",
    hint: "Cash, card, mobile money, bank transfer or store credit",
    kind: "core",
    required: false,
    aliases: [
      "payment method",
      "payment",
      "payment type",
      "paid by",
      "paid with",
      "method",
      "mode of payment",
      "payment mode",
      "tender",
      "tender type",
      "channel",
      "momo",
      "mode",
    ],
  },
  {
    key: "customer",
    label: "Customer",
    hint: "Customer name. Matched to your existing customers",
    kind: "core",
    required: false,
    aliases: [
      "customer",
      "customer name",
      "client",
      "client name",
      "buyer",
      "sold to",
      "account",
      "account name",
      "patron",
      "member",
    ],
  },
  {
    key: "receipt_no",
    label: "Receipt number",
    hint: "Groups several rows into one sale when they share a number",
    kind: "core",
    required: false,
    aliases: [
      "receipt",
      "receipt no",
      "receipt number",
      "invoice",
      "invoice no",
      "invoice number",
      "order",
      "order no",
      "order number",
      "order id",
      "transaction",
      "transaction no",
      "transaction id",
      "ref",
      "reference",
      "reference no",
      "bill no",
      "sale id",
      "doc no",
    ],
  },
  {
    key: "notes",
    label: "Notes",
    hint: "Free text kept against the sale",
    kind: "core",
    required: false,
    aliases: ["notes", "note", "remarks", "remark", "comment", "comments", "memo"],
  },
  {
    key: "profit",
    label: "Profit",
    hint: "Kept on the line and used to work out cost price. Not added to the sale",
    kind: "reference",
    required: false,
    aliases: [
      "profit",
      "gross profit",
      "net profit",
      "margin",
      "gross margin",
      "markup",
      "gain",
      "earnings",
    ],
  },
  {
    key: "expense",
    label: "Expense",
    hint: "Kept on the line for reference. Doesn't change revenue",
    kind: "reference",
    required: false,
    // Deliberately not "cost": that belongs to unit price ("unit cost") and
    // letting it match here would quietly steal the selling price column.
    aliases: [
      "expense",
      "expenses",
      "overhead",
      "overheads",
      "outgoing",
      "outgoings",
      "expenditure",
      "spend",
    ],
  },
  {
    key: "monthly_total",
    label: "Monthly / running total",
    hint: "A total your sheet worked out. Read but not imported, so it can't be counted twice",
    kind: "summary",
    required: false,
    aliases: [
      "monthly sales",
      "monthly total",
      "month total",
      "monthly",
      "running total",
      "cumulative",
      "cumulative total",
      "daily total",
      "period total",
      "total for the month",
    ],
  },
];

export const SALE_FIELD_BY_KEY = new Map(SALE_FIELDS.map((f) => [f.key, f]));

/**
 * Strip a header down to comparable words: lowercase, punctuation and
 * currency markers out, runs of space collapsed. "Unit Price (GH₵)" and
 * "unit_price" both land on "unit price".
 */
export function normaliseHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Higher wins. Below MIN_CONFIDENT_SCORE we leave the column unmapped. */
const MIN_CONFIDENT_SCORE = 60;

function scoreHeader(header: string, field: SaleField): number {
  const h = normaliseHeader(header);
  if (!h) return 0;

  const words = h.split(" ");
  // Match singulars too, so a heading of "Items" or "Units" still finds the
  // "item"/"unit" alias without every alias needing both spellings listed.
  const vocabulary = new Set(words);
  for (const w of words) {
    if (w.length > 3 && w.endsWith("s")) vocabulary.add(w.slice(0, -1));
  }

  let best = 0;
  for (const alias of field.aliases) {
    if (h === alias) return 100;

    // Whole-word containment. "total amount usd" still reads as a total;
    // "amt" does not accidentally match "payment".
    const aliasWords = alias.split(" ");
    const containsAlias = aliasWords.every((w) => vocabulary.has(w));
    if (containsAlias) best = Math.max(best, 85 - (words.length - aliasWords.length));

    if (words.length === 1 && aliasWords.includes(words[0])) {
      best = Math.max(best, 65);
    }
  }
  return best;
}

/**
 * Find the row that holds the column headings.
 *
 * Sheets people actually keep rarely start with their header: there is a
 * title across the top, often a month or section banner under it, and the
 * headings come third. Rather than assume row 1, score the opening rows by
 * how many of their cells read as field names and take the strongest.
 *
 * @param rows  The first rows of the sheet, in order.
 * @returns 1-based row number; 1 when nothing scores.
 */
export function detectHeaderRow(rows: (string | number | boolean | Date | null)[][]): number {
  const LIMIT = Math.min(rows.length, 15);
  let bestRow = 1;
  let bestScore = 0;

  for (let i = 0; i < LIMIT; i += 1) {
    const cells = rows[i] ?? [];
    // A title row is one merged cell; a header row names most of its columns.
    const filled = cells.filter(
      (c) => c !== null && c !== undefined && String(c).trim() !== ""
    ).length;
    if (filled < 2) continue;

    let hits = 0;
    for (const cell of cells) {
      if (cell === null || cell === undefined) continue;
      const text = String(cell).trim();
      if (!text) continue;
      // Only headings count — a value that happens to look like one does not,
      // which is what keeps a data row from being mistaken for the header.
      const matched = SALE_FIELDS.some((f) => scoreHeader(text, f) >= 85);
      if (matched) hits += 1;
    }

    if (hits > bestScore) {
      bestScore = hits;
      bestRow = i + 1;
    }
  }

  return bestScore >= 2 ? bestRow : 1;
}

export type ColumnMapping = Record<number, SaleFieldKey | null>;

/**
 * Guess which spreadsheet column feeds which system field.
 *
 * Resolved globally rather than column by column: every (column, field) pair
 * is scored, then the strongest pairs are taken first. A sheet with both
 * "Price" and "Total Price" would otherwise let whichever came first claim
 * the total, and the second column would find its field already taken.
 */
export function autoDetectMapping(headers: string[]): ColumnMapping {
  const candidates: { col: number; key: SaleFieldKey; score: number }[] = [];

  headers.forEach((header, col) => {
    for (const field of SALE_FIELDS) {
      const score = scoreHeader(header, field);
      if (score >= MIN_CONFIDENT_SCORE) {
        candidates.push({ col, key: field.key, score });
      }
    }
  });

  candidates.sort((a, b) => b.score - a.score || a.col - b.col);

  const mapping: ColumnMapping = {};
  const usedCols = new Set<number>();
  const usedKeys = new Set<SaleFieldKey>();

  for (const c of candidates) {
    if (usedCols.has(c.col) || usedKeys.has(c.key)) continue;
    mapping[c.col] = c.key;
    usedCols.add(c.col);
    usedKeys.add(c.key);
  }

  headers.forEach((_, col) => {
    if (!(col in mapping)) mapping[col] = null;
  });

  return mapping;
}

/** Fields still needed before an import can run. */
export function missingRequiredFields(mapping: ColumnMapping): SaleField[] {
  const mapped = new Set(Object.values(mapping).filter(Boolean));
  return SALE_FIELDS.filter((f) => f.required && !mapped.has(f.key));
}

/**
 * A sale needs a figure to bank. Price and total are individually optional —
 * either one implies the other — but between them at least one must arrive.
 */
export function hasAmountSource(mapping: ColumnMapping): boolean {
  const mapped = new Set(Object.values(mapping).filter(Boolean));
  return mapped.has("unit_price") || mapped.has("total_amount");
}
