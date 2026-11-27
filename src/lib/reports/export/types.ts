/**
 * One shape for every downloadable report.
 * ─────────────────────────────────────────────────────────────────────────────
 * A module (Sales, Expenses, Customers, Products, Reports) describes its
 * report once, as key figures plus tables, and the same description becomes
 * either an Excel workbook (./excel.ts) or a PDF (./pdf.ts). That is what
 * keeps the exports consistent: same heading, same tiles, same table style,
 * same file naming, wherever the button is pressed.
 */

export type ColKind = "text" | "money" | "count" | "qty" | "pct" | "date" | "datetime" | "phone";

export type ReportCell = string | number | null | undefined;

export type ReportColumn = {
  header: string;
  kind?: ColKind;
  /** Excel width in characters. Defaults by kind. */
  width?: number;
  /** PDF width in points, for long text columns. */
  pdfWidth?: number;
};

export type ReportTable = {
  title: string;
  columns: ReportColumn[];
  /** Dates are ISO strings in date/datetime columns; percentages are fractions. */
  rows: ReportCell[][];
  total?: ReportCell[];
  /**
   * summary: on the Excel Summary sheet and the PDF's first pages.
   * detail: its own Excel sheet, and its own pages at the end of the PDF.
   */
  placement: "summary" | "detail";
  /** Excel sheet name for a detail table (31 characters at most). */
  sheet?: string;
  /** Leave out of the PDF (a sheet too wide or long to print usefully). */
  excelOnly?: boolean;
  /** Leave out of Excel (a compact print version of a wider sheet). */
  pdfOnly?: boolean;
  /** Rows shown greyed out (cancelled, archived). */
  mutedRows?: number[];
  /** PDF: may sit beside the next half-width summary table. */
  half?: boolean;
  /** Shown under the title when the table has no rows. */
  empty?: string;
};

export type ReportKpi = { label: string; value: ReportCell; kind?: ColKind };

export type ReportDocument = {
  /** "Expenses report" */
  title: string;
  /** "expenses-report", used in the file name. */
  fileStem: string;
  kpis: ReportKpi[];
  /** Short lines under the tiles. */
  notes?: string[];
  tables: ReportTable[];
};

/** What the report covers, printed on its heading. */
export type ReportScope = {
  businessName: string;
  branchName: string;
  period: string;
  filters: string[];
  generatedAt: Date;
  generatedBy: string;
  currency: string;
  logoDataUrl?: string | null;
  logoSize?: { width: number; height: number } | null;
  /** Brand colour for headings and table heads (hex). */
  accent?: string | null;
};

export type ReportFormat = "excel" | "pdf";

/* ── Shared formatting ───────────────────────────────────────────────── */

export const isNumericKind = (k?: ColKind) =>
  k === "money" || k === "count" || k === "qty" || k === "pct";

export function formatCell(value: ReportCell, kind: ColKind = "text"): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "string" && kind !== "date" && kind !== "datetime") return value;
  switch (kind) {
    case "money":
      return Number(value).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case "count":
      return Number(value).toLocaleString("en-GH", { maximumFractionDigits: 0 });
    case "qty":
      return Number(value).toLocaleString("en-GH", { maximumFractionDigits: 2 });
    case "pct":
      return `${(Number(value) * 100).toFixed(1)}%`;
    case "date":
      return new Date(String(value).length === 10 ? `${value}T12:00:00` : String(value)).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    case "datetime":
      return new Date(String(value)).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    default:
      return String(value);
  }
}

/** "1 product", "3 products". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-GH")} ${n === 1 ? one : many}`;
}

export function fmtDay(d: string): string {
  return new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** "1 Nov 2026 to 3 Nov 2026", for a page's date range. */
export function rangeLabel(from?: string | null, to?: string | null): string {
  if (from && to) return from === to ? fmtDay(from) : `${fmtDay(from)} to ${fmtDay(to)}`;
  if (from) return `From ${fmtDay(from)}`;
  if (to) return `Up to ${fmtDay(to)}`;
  return "All dates";
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "shop";
}

/** "expenses-report-test-blemo-2026-11-01-to-2026-11-03.pdf" */
export function reportFilename(doc: ReportDocument, scope: ReportScope, format: ReportFormat, from?: string, to?: string) {
  const when = from && to ? (from === to ? from : `${from}-to-${to}`) : new Date().toISOString().slice(0, 10);
  return `${doc.fileStem}-${slug(scope.businessName)}-${when}.${format === "pdf" ? "pdf" : "xlsx"}`;
}
