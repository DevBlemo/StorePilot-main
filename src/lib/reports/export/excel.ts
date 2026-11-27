"use client";

import type { ColKind, ReportCell, ReportDocument, ReportScope, ReportTable } from "./types";

/**
 * A ReportDocument as an Excel workbook.
 * ─────────────────────────────────────────────────────────────────────────────
 * Sheet one is the Summary: heading, key figures, then the summary tables one
 * under another. Every detail table gets its own sheet with a frozen header,
 * so it can be sorted, filtered and pivoted straight away. Money, quantities
 * and percentages are real numbers and dates are real dates.
 */

type Cell = Record<string, unknown> | null;
type Row = Cell[];

const FORMATS: Partial<Record<ColKind, string>> = {
  money: "#,##0.00",
  count: "#,##0",
  qty: "#,##0.##",
  pct: "0.0%",
  date: "dd/mm/yyyy",
  datetime: "dd/mm/yyyy hh:mm",
};

const DEFAULT_WIDTH: Record<ColKind, number> = {
  text: 22,
  money: 14,
  count: 10,
  qty: 11,
  pct: 10,
  date: 12,
  datetime: 17,
  phone: 15,
};

const HEAD_BG = "#ecfccb";
const TOTAL_BG = "#f3f4f6";

function cell(value: ReportCell, kind: ColKind = "text", extra: Record<string, unknown> = {}): Cell {
  if (value === null || value === undefined || value === "") return extra.backgroundColor ? { value: "", ...extra } : null;
  if ((kind === "date" || kind === "datetime") && typeof value === "string") {
    const d = new Date(value.length === 10 ? `${value}T12:00:00` : value);
    if (!Number.isNaN(d.getTime())) return { value: d, type: Date, format: FORMATS[kind], ...extra };
  }
  if (typeof value === "number" && (kind === "money" || kind === "count" || kind === "qty" || kind === "pct")) {
    return { value: Math.round(value * 10000) / 10000, type: Number, format: FORMATS[kind], ...extra };
  }
  return { value: String(value), type: String, ...(kind === "phone" ? { format: "@" } : {}), ...extra };
}

function headRow(t: ReportTable): Row {
  return t.columns.map((c) => ({
    value: c.header,
    fontWeight: "bold",
    backgroundColor: HEAD_BG,
    bottomBorderStyle: "thin",
    bottomBorderColor: "#a3a3a3",
    ...(c.kind && c.kind !== "text" && c.kind !== "phone" ? { align: "right" } : {}),
  }));
}

function bodyRows(t: ReportTable): Row[] {
  const muted = new Set(t.mutedRows ?? []);
  return t.rows.map((r, i) =>
    t.columns.map((c, j) => cell(r[j], c.kind, muted.has(i) ? { textColor: "#9ca3af" } : {}))
  );
}

function totalRow(t: ReportTable): Row | null {
  if (!t.total) return null;
  return t.columns.map((c, j) =>
    cell(t.total![j], c.kind, { fontWeight: "bold", backgroundColor: TOTAL_BG, topBorderStyle: "thin" })
  );
}

function summarySheet(doc: ReportDocument, scope: ReportScope, accent: string) {
  const summary = doc.tables.filter((t) => t.placement === "summary" && !t.pdfOnly);
  const width = Math.max(2, ...summary.map((t) => t.columns.length));
  const pad = (row: Row): Row => [...row, ...Array(Math.max(0, width - row.length)).fill(null)];
  const title = (text: string, size = 12): Row =>
    pad([{ value: text, fontWeight: "bold", fontSize: size, textColor: accent, columnSpan: width }]);
  const line = (text: string, color?: string): Row =>
    pad([{ value: text, columnSpan: width, ...(color ? { textColor: color } : {}) }]);

  const rows: Row[] = [
    title(`${scope.businessName} ${doc.title.toLowerCase()}`, 16),
    line(scope.branchName),
    line(`Period: ${scope.period}`),
    ...(scope.filters.length ? [line(`Filters: ${scope.filters.join(" · ")}`)] : []),
    line(`Generated ${scope.generatedAt.toLocaleString("en-GB")} by ${scope.generatedBy}`, "#6b7280"),
    pad([]),
    title("Key figures"),
    ...doc.kpis.map((k) => pad([cell(k.label), cell(k.value, k.kind ?? "text", { fontWeight: "bold" })])),
  ];
  for (const n of doc.notes ?? []) rows.push(line(n, "#6b7280"));

  for (const t of summary) {
    rows.push(pad([]), title(t.title));
    if (!t.rows.length) {
      rows.push(line(t.empty ?? "Nothing to show for this period.", "#6b7280"));
      continue;
    }
    rows.push(pad(headRow(t)), ...bodyRows(t).map(pad));
    const tot = totalRow(t);
    if (tot) rows.push(pad(tot));
  }

  // Widest content per column, within reason.
  const columns = Array.from({ length: width }, (_, i) => ({
    width: i === 0 ? 34 : Math.max(14, ...summary.map((t) => (t.columns[i] ? Math.min(t.columns[i].width ?? 14, 24) : 0))),
  }));
  return { data: rows, sheet: "Summary", columns, showGridLines: false };
}

function detailSheet(t: ReportTable, used: Set<string>) {
  let name = (t.sheet ?? t.title).replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
  while (used.has(name)) name = `${name.slice(0, 28)} ${used.size}`;
  used.add(name);
  const rows: Row[] = [headRow(t), ...bodyRows(t)];
  const tot = totalRow(t);
  if (tot) rows.push(tot);
  return {
    data: rows,
    sheet: name,
    columns: t.columns.map((c) => ({ width: c.width ?? DEFAULT_WIDTH[c.kind ?? "text"] })),
    stickyRowsCount: 1,
  };
}

export async function downloadReportExcel(
  doc: ReportDocument,
  scope: ReportScope,
  filename: string
): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const accent = scope.accent && /^#[0-9a-f]{6}$/i.test(scope.accent) ? scope.accent : "#3f6212";
  const used = new Set<string>(["Summary"]);
  const sheets = [
    summarySheet(doc, scope, accent),
    ...doc.tables.filter((t) => t.placement === "detail" && !t.pdfOnly).map((t) => detailSheet(t, used)),
  ];
  await writeXlsxFile(sheets as never, { fontFamily: "Calibri", fontSize: 11 }).toFile(filename);
}
