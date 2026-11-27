/**
 * The standard sales import template.
 * ─────────────────────────────────────────────────────────────────────────────
 * A second way in, beside the column mapper — not a replacement for it. The
 * mapper exists because a shop's own book is messy: a title across the top, a
 * month banner under it, the date written once per day, running subtotals
 * interleaved with the sales. That is real and worth supporting. This is for
 * the other user: the one happy to reshape their data into a known form, for
 * whom the mapping step is friction rather than help.
 *
 * The headers below are chosen so a template-shaped file scores an exact match
 * against the aliases in `fields.ts`. So it imports through the existing
 * pipeline with the mapping already correct — the template is "the shape that
 * always maps perfectly", not a separate code path with its own parser and its
 * own bugs.
 *
 * TWO DELIBERATE OMISSIONS
 *
 *   No `Total Amount` column. Quantity × Unit Price is the total, and a sheet
 *   carrying both invites the two to disagree — at which point the import has
 *   to pick one and silently overrule the user. A book that only ever recorded
 *   line totals writes Quantity 1 and puts the total in Unit Price, which
 *   needs no explaining and no arithmetic.
 *
 *   No sample data rows. A sample left in by someone who filled in the rows
 *   beneath it becomes a real sale in a real ledger. The worked example lives
 *   on the Instructions sheet, where it cannot be imported.
 */

import { normaliseHeader } from "./fields";

export type TemplateColumn = {
  /** Written into the sheet. `{currency}` is substituted at generation. */
  header: string;
  required: boolean;
  width: number;
  /** Shown in the Instructions sheet. */
  guidance: string;
};

/**
 * The single source of truth for the template: generation reads it to build
 * the workbook, and detection reads it to recognise one coming back.
 */
export const TEMPLATE_COLUMNS: readonly TemplateColumn[] = [
  {
    header: "Date",
    required: true,
    width: 14,
    guidance:
      "The day the sale happened, written as YYYY-MM-DD (e.g. 2026-03-14). A real Excel date cell works too. Rows with no date cannot be imported.",
  },
  {
    header: "Receipt No",
    required: false,
    width: 14,
    guidance:
      "Optional. Write the same value on several rows to group them into ONE sale with several items. Leave blank for a sale with a single item.",
  },
  {
    header: "Product",
    required: true,
    width: 34,
    guidance:
      "Product name. Matched against your catalogue by name; anything unmatched is listed before the import runs so you can create it.",
  },
  {
    header: "Quantity",
    required: true,
    width: 10,
    guidance: "How many units were sold. Must be greater than zero.",
  },
  {
    header: "Unit Price ({currency})",
    required: true,
    width: 16,
    guidance:
      "The price of ONE unit. The line total is worked out for you. If your book only recorded a line total, put 1 in Quantity and the total here.",
  },
  {
    header: "Discount",
    required: false,
    width: 12,
    guidance:
      "Optional. Cash taken off this line, not a percentage. Leave blank for none.",
  },
  {
    header: "Payment Method",
    required: false,
    width: 18,
    guidance:
      "Optional. Cash, Card, Mobile Money, Bank Transfer or Store Credit. Common wording is understood too (MoMo, MTN, Visa, Transfer, Cheque). Blank rows use the default you choose when uploading.",
  },
  {
    header: "Customer",
    required: false,
    width: 22,
    guidance:
      "Optional. Matched to your existing customers. A name that matches nobody is kept in the sale's notes rather than creating a new customer record.",
  },
  {
    header: "Notes",
    required: false,
    width: 28,
    guidance: "Optional. Free text kept against the sale.",
  },
];

/** Header text with the org's currency substituted in. */
export function templateHeaders(currency: string): string[] {
  return TEMPLATE_COLUMNS.map((c) =>
    c.header.replace("{currency}", currency || "GHS")
  );
}

/**
 * Does this uploaded sheet look like our template?
 *
 * Compared on normalised headers, so the currency in "Unit Price (GHS)" — and
 * any other parenthetical — is stripped before matching, and a file generated
 * for one currency is still recognised in another. Order and extra columns are
 * tolerated: the test is that every template column is present, because that
 * is what makes carrying values down unnecessary.
 */
export function isTemplateSheet(headers: string[]): boolean {
  const present = new Set(headers.map(normaliseHeader).filter(Boolean));
  return TEMPLATE_COLUMNS.every((c) =>
    present.has(normaliseHeader(c.header.replace("{currency}", "")))
  );
}

/* ── Workbook generation ─────────────────────────────────────────────── */

const HEADER_BG_REQUIRED = "#1F3A1F";
const HEADER_BG_OPTIONAL = "#4B5563";
const SECTION_BG = "#F1F5F9";

type Cell = Record<string, unknown> | null;

export type TemplateSheet = {
  data: Cell[][];
  sheet: string;
  columns: { width: number }[];
  stickyRowsCount?: number;
};

/**
 * The workbook as plain data — no file, no browser.
 *
 * Kept separate from the download so the thing that defines the template can
 * be generated and read back in a test without a DOM.
 */
export function buildTemplateWorkbook(options: {
  currency: string;
  businessName?: string | null;
}): TemplateSheet[] {
  const currency = options.currency || "GHS";

  // ── Sheet 1: the sheet people actually fill in ──
  // Headers only. Required columns are marked in the header itself, so the
  // rule travels with the file rather than living in a dialog the user has
  // already closed.
  const salesHeader: Cell[] = TEMPLATE_COLUMNS.map((c) => ({
    value: c.header.replace("{currency}", currency) + (c.required ? " *" : ""),
    fontWeight: "bold",
    color: "#FFFFFF",
    backgroundColor: c.required ? HEADER_BG_REQUIRED : HEADER_BG_OPTIONAL,
    align: "left",
    wrap: true,
  }));

  // ── Sheet 2: how to fill it in, plus a worked example ──
  const title = (text: string): Cell[] => [
    { value: text, fontWeight: "bold", fontSize: 13, span: 3 },
  ];
  const blank: Cell[] = [null];

  const instructions: Cell[][] = [
    title("Sales import template"),
    [
      {
        value: options.businessName
          ? `Prepared for ${options.businessName}. Amounts are in ${currency}.`
          : `Amounts are in ${currency}.`,
        span: 3,
        wrap: true,
      },
    ],
    blank,
    title("How to use it"),
    ...[
      "1. Open the “Sales” sheet and enter one row for each item sold.",
      "2. Columns marked * are required. Leave any other column blank if you don't have it.",
      "3. Save the file as .xlsx, then upload it in Sales → Import sales.",
      "4. Nothing is written until you have reviewed the summary and pressed Import.",
      "5. Importing does NOT change your stock levels — these goods left the shelf before the system was keeping count.",
    ].map((line) => [{ value: line, span: 3, wrap: true }] as Cell[]),
    blank,
    title("Columns"),
    [
      { value: "Column", fontWeight: "bold", backgroundColor: SECTION_BG },
      { value: "Required", fontWeight: "bold", backgroundColor: SECTION_BG },
      { value: "What to put in it", fontWeight: "bold", backgroundColor: SECTION_BG },
    ],
    ...TEMPLATE_COLUMNS.map(
      (c): Cell[] => [
        { value: c.header.replace("{currency}", currency), fontWeight: "bold" },
        { value: c.required ? "Yes" : "Optional" },
        { value: c.guidance, wrap: true },
      ]
    ),
    blank,
    title("Example"),
    [
      {
        value:
          "The first two rows share receipt R-1001, so they import as ONE sale with two items. The third row has its own receipt number and imports as a separate sale.",
        span: 3,
        wrap: true,
      },
    ],
    templateHeaders(currency).map(
      (h): Cell => ({ value: h, fontWeight: "bold", backgroundColor: SECTION_BG })
    ),
    [
      { value: "2026-03-14" },
      { value: "R-1001" },
      { value: "Coca-Cola 500ml" },
      { value: 2, type: Number },
      { value: 5, type: Number },
      null,
      { value: "Cash" },
      { value: "Ama Mensah" },
      null,
    ],
    [
      { value: "2026-03-14" },
      { value: "R-1001" },
      { value: "Bread Loaf" },
      { value: 1, type: Number },
      { value: 12.5, type: Number },
      { value: 2.5, type: Number },
      { value: "Cash" },
      { value: "Ama Mensah" },
      null,
    ],
    [
      { value: "2026-03-15" },
      { value: "R-1002" },
      { value: "COKE-500" },
      { value: 3, type: Number },
      { value: 5, type: Number },
      null,
      { value: "MoMo" },
      null,
      { value: "Regular customer" },
    ],
    blank,
    title("Two things worth knowing"),
    ...[
      "Re-uploading the same file will not duplicate your sales. Rows already imported are recognised and reported as skipped, so it is safe to correct a few rows and upload the whole file again.",
      "If your existing book is laid out differently — a title row, the date written once per day, monthly subtotals — you do not need this template at all. Upload your own file instead and the importer will help you map its columns.",
    ].map((line) => [{ value: line, span: 3, wrap: true }] as Cell[]),
  ];

  return [
    {
      data: [salesHeader],
      sheet: "Sales",
      columns: TEMPLATE_COLUMNS.map((c) => ({ width: c.width })),
      // The header stays visible however far down the sheet someone types.
      stickyRowsCount: 1,
    },
    {
      data: instructions,
      sheet: "Instructions",
      columns: [{ width: 26 }, { width: 12 }, { width: 86 }],
    },
  ];
}

/**
 * Build the workbook and hand it to the browser as a download.
 *
 * `write-excel-file` is imported on demand for the same reason the reader is:
 * most sessions never open this dialog, and neither belongs in the dashboard's
 * initial bundle.
 */
export async function downloadSalesTemplate(options: {
  currency: string;
  businessName?: string | null;
}): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const sheets = buildTemplateWorkbook(options);
  await writeXlsxFile(sheets as never, {
    fontFamily: "Calibri",
    fontSize: 11,
  }).toFile("storepilot-sales-template.xlsx");
}
