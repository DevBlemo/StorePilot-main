/**
 * Generating the product import template.
 *
 * Three sheets, in the order they matter:
 *
 *   Products      one row per product. The only sheet most shops touch.
 *   Units         optional, and only for products sold in more than one size.
 *   Instructions  what every column means, and the two rules that decide
 *                 whether the numbers come out right.
 *
 * Each data sheet ships with ONE worked example row, filled in, so the shape
 * is obvious without reading anything. That row is a hazard as much as a
 * help — a catalogue is a real thing to get wrong — so `isExampleRow` below
 * recognises it on the way back in and the importer skips it by name rather
 * than quietly creating a product nobody sells.
 */

import {
  headersFor,
  PRODUCT_COLUMNS,
  UNIT_COLUMNS,
  type ColumnSpec,
} from "./columns";
import type { ProductDraft } from "./parse";

const HEADER_BG_REQUIRED = "#1F3A1F";
const HEADER_BG_OPTIONAL = "#4B5563";
const SECTION_BG = "#F1F5F9";
const EXAMPLE_BG = "#FEF9C3";

type Cell = Record<string, unknown> | null;

export type TemplateSheet = {
  data: Cell[][];
  sheet: string;
  columns: { width: number }[];
  stickyRowsCount?: number;
};

/** The example product, by the fields that identify an untouched row. */
export const EXAMPLE_PRODUCT_NAME = "Paracetamol 500mg";
const EXAMPLE_DESCRIPTION = "Pack of 12 strips";
const EXAMPLE_PRICE = 1.5;

/**
 * True when a row is still the untouched example.
 *
 * Name, description and price together: a shop that genuinely stocks
 * paracetamol will have its own description or price, and should not be
 * stopped from importing it.
 */
export function isExampleRow(
  draft: Pick<ProductDraft, "name" | "description" | "base_price">
): boolean {
  return (
    draft.name.trim().toLowerCase() === EXAMPLE_PRODUCT_NAME.toLowerCase() &&
    (draft.description ?? "").trim().toLowerCase() === EXAMPLE_DESCRIPTION.toLowerCase() &&
    draft.base_price === EXAMPLE_PRICE
  );
}

function headerRow(columns: readonly ColumnSpec[], currency: string): Cell[] {
  return headersFor(columns, currency).map((label, i) => ({
    value: label + (columns[i].required ? " *" : ""),
    fontWeight: "bold",
    color: "#FFFFFF",
    backgroundColor: columns[i].required ? HEADER_BG_REQUIRED : HEADER_BG_OPTIONAL,
    align: "left",
    wrap: true,
  }));
}

function exampleRow(columns: readonly ColumnSpec[]): Cell[] {
  return columns.map((c) =>
    c.example === null || c.example === undefined
      ? { value: null, backgroundColor: EXAMPLE_BG }
      : {
          value: c.example,
          type: typeof c.example === "number" ? Number : String,
          backgroundColor: EXAMPLE_BG,
          italic: true,
        }
  );
}

export function buildProductTemplate(options: {
  currency: string;
  businessName?: string | null;
}): TemplateSheet[] {
  const currency = options.currency || "GHS";

  const title = (t: string): Cell[] => [
    { value: t, fontWeight: "bold", fontSize: 13, span: 3 },
  ];
  const para = (t: string): Cell[] => [{ value: t, span: 3, wrap: true }];
  const blank: Cell[] = [null];

  const instructions: Cell[][] = [
    title("Product import template"),
    para(
      options.businessName
        ? `Prepared for ${options.businessName}. Prices are in ${currency}.`
        : `Prices are in ${currency}.`
    ),
    blank,

    title("How to use it"),
    ...[
      "1. Fill in the “Products” sheet — one row per product.",
      "2. Delete the yellow example row before you upload. If you forget, the import skips it.",
      "3. Columns marked * are required. Leave anything else blank if you don't have it.",
      "4. Only fill in the “Units” sheet if you sell something in more than one size (a box AND a packet).",
      "5. Save as .xlsx and upload it in Products → Import.",
      "6. Nothing is written until you have reviewed the summary and pressed Import.",
    ].map(para),
    blank,

    title("The two rules that decide whether your numbers come out right"),
    para(
      "1. The Unit column is the SMALLEST unit you count and sell. If you buy boxes of 12 packets and sell loose packets, your unit is “packet” — not “box”.",
    ),
    para(
      "2. Everything else on the row counts in that unit. Selling Price is the price of one packet. Opening Stock is how many packets you have. Reorder Point is a number of packets. Boxes go on the Units sheet, where you say how many packets are inside one.",
    ),
    blank,

    title("Products sheet — columns"),
    [
      { value: "Column", fontWeight: "bold", backgroundColor: SECTION_BG },
      { value: "Required", fontWeight: "bold", backgroundColor: SECTION_BG },
      { value: "What to put in it", fontWeight: "bold", backgroundColor: SECTION_BG },
    ],
    ...PRODUCT_COLUMNS.map(
      (c): Cell[] => [
        { value: c.header.replace("{currency}", currency), fontWeight: "bold" },
        { value: c.required ? "Yes" : "Optional" },
        { value: c.guidance, wrap: true },
      ]
    ),
    blank,

    title("Units sheet — only for multi-size products"),
    para(
      "Leave this sheet empty unless a product is sold in more than one size. The example: paracetamol is counted in packets, and also sold by the box of 12. One row on the Units sheet says so.",
    ),
    [
      { value: "Column", fontWeight: "bold", backgroundColor: SECTION_BG },
      { value: "Required", fontWeight: "bold", backgroundColor: SECTION_BG },
      { value: "What to put in it", fontWeight: "bold", backgroundColor: SECTION_BG },
    ],
    ...UNIT_COLUMNS.map(
      (c): Cell[] => [
        { value: c.header.replace("{currency}", currency), fontWeight: "bold" },
        { value: c.required ? "Yes" : "Optional" },
        { value: c.guidance, wrap: true },
      ]
    ),
    blank,

    title("Importing more than once is safe"),
    ...[
      "Rows are matched to existing products by Name, so re-uploading a corrected file updates those products instead of creating duplicates. Keep names spelled the same each time.",
      "Opening Stock is the exception: it is only applied to products the import creates. A product you already trade on keeps the stock figure your sales and stock takes have built up. Adjust that from Inventory, not from here.",
      "Categories named here that don't exist yet are created for this branch. Products are per-branch, so run the import once for each branch that stocks them.",
    ].map(para),
  ];

  return [
    {
      data: [headerRow(PRODUCT_COLUMNS, currency), exampleRow(PRODUCT_COLUMNS)],
      sheet: "Products",
      columns: PRODUCT_COLUMNS.map((c) => ({ width: c.width })),
      stickyRowsCount: 1,
    },
    {
      data: [headerRow(UNIT_COLUMNS, currency), exampleRow(UNIT_COLUMNS)],
      sheet: "Units",
      columns: UNIT_COLUMNS.map((c) => ({ width: c.width })),
      stickyRowsCount: 1,
    },
    {
      data: instructions,
      sheet: "Instructions",
      columns: [{ width: 28 }, { width: 12 }, { width: 92 }],
    },
  ];
}

/**
 * Build the workbook and hand it to the browser as a download.
 *
 * `write-excel-file` is loaded on demand — most sessions never open this
 * dialog, and it has no business in the dashboard's initial bundle.
 */
export async function downloadProductTemplate(options: {
  currency: string;
  businessName?: string | null;
}): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  await writeXlsxFile(buildProductTemplate(options) as never, {
    fontFamily: "Calibri",
    fontSize: 11,
  }).toFile("storepilot-products-template.xlsx");
}
