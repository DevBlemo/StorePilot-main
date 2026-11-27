"use client";

import {
  STOCK_STATUS_FILTER_LABELS,
  STOCK_STATUS_LABELS,
  type StockStatus,
  type StockStatusFilter,
} from "@/lib/inventory/stock-status";

/**
 * Printable stock-status report.
 *
 * Rendered into a hidden iframe and sent straight to the print dialog, where
 * "Save as PDF" is the destination on every desktop browser. That's the same
 * route invoices and receipts already take in this app — it keeps the export
 * dependency-free, works with no connection, and avoids shipping a PDF
 * engine to every till just to print a stock list.
 *
 * The document is built from scratch rather than by printing the page: the
 * report needs its own header block, its own column set and no chrome, and a
 * print stylesheet over the live DOM would be fighting the app's layout for
 * all of it.
 */

export type StockReportRow = {
  name: string;
  /** Stock as the shop reads it, e.g. "5 Packs" or "150 each". */
  stockLabel: string;
  /** Underlying base-unit figure — what reconciles against a shelf count. */
  baseQuantity: number;
  unit: string;
  /** Blank in All Branches mode, where thresholds differ per branch. */
  reorderPoint: string;
  status: StockStatus;
  /** All Branches mode only: how many locations hold this product. */
  branches?: string;
};

export type StockReportOptions = {
  businessName: string;
  branchName: string;
  filter: StockStatusFilter;
  /** Echoed into the header so a printed page explains its own scope. */
  search?: string;
  rows: StockReportRow[];
  /** True when rows are org-wide totals rather than one branch's shelves. */
  allBranches: boolean;
};

export function printStockReport(options: StockReportOptions): void {
  const { businessName, branchName, filter, search, rows, allBranches } =
    options;

  const generatedAt = new Date().toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const totalUnits = rows.reduce((sum, r) => sum + r.baseQuantity, 0);
  const counts = {
    in_stock: rows.filter((r) => r.status === "in_stock").length,
    low_stock: rows.filter((r) => r.status === "low_stock").length,
    out_of_stock: rows.filter((r) => r.status === "out_of_stock").length,
  };

  const columns = allBranches
    ? ["#", "Product", "Total stock", "Base units", "Branches", "Status"]
    : ["#", "Product", "Stock", "Base units", "Reorder at", "Status"];

  const body = rows
    .map((row, index) => {
      const cells = allBranches
        ? [
          String(index + 1),
          esc(row.name),
          esc(row.stockLabel),
          `${fmtNum(row.baseQuantity)} ${esc(row.unit)}`,
          esc(row.branches ?? "—"),
          STOCK_STATUS_LABELS[row.status],
        ]
        : [
          String(index + 1),
          esc(row.name),
          esc(row.stockLabel),
          `${fmtNum(row.baseQuantity)} ${esc(row.unit)}`,
          esc(row.reorderPoint || "—"),
          STOCK_STATUS_LABELS[row.status],
        ];
      return `<tr>${cells
        .map((c, i) => {
          const cls = [
            i === 0 ? "num" : "",
            i === cells.length - 1 ? `status ${row.status}` : "",
            i === 4 ? "right" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return `<td${cls ? ` class="${cls}"` : ""}>${c}</td>`;
        })
        .join("")}</tr>`;
    })
    .join("");

  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${esc(reportTitle(filter))} — ${esc(businessName)}</title>
    <style>
      @page { size: A4; margin: 14mm; }
      * { box-sizing: border-box; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        color: #111; margin: 0; font-size: 11px; line-height: 1.45;
      }
      header { border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 14px; }
      .business { font-size: 17px; font-weight: 700; letter-spacing: -0.01em; }
      .title { font-size: 13px; font-weight: 600; margin-top: 2px; }
      .meta { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 4px 22px; color: #555; font-size: 10.5px; }
      .meta b { color: #111; font-weight: 600; }

      .summary { display: flex; gap: 10px; margin-bottom: 14px; }
      .card { flex: 1; border: 1px solid #d8d8d8; border-radius: 5px; padding: 8px 10px; }
      .card .n { font-size: 16px; font-weight: 700; }
      .card .l { color: #666; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.04em; }

      table { width: 100%; border-collapse: collapse; }
      thead { display: table-header-group; }
      th {
        text-align: left; font-size: 9.5px; text-transform: uppercase;
        letter-spacing: 0.05em; color: #444; border-bottom: 1px solid #111;
        padding: 6px 6px; white-space: nowrap;
      }
      td { padding: 6px 6px; border-bottom: 1px solid #ececec; vertical-align: top; }
      tr { page-break-inside: avoid; }
      td.num { color: #888; width: 26px; }
      td.right { text-align: right; white-space: nowrap; }
      td.status { white-space: nowrap; font-weight: 600; }
      td.status.in_stock { color: #15803d; }
      td.status.low_stock { color: #b45309; }
      td.status.out_of_stock { color: #b91c1c; }
      tbody tr:nth-child(even) td { background: #fafafa; }

      tfoot td { padding-top: 8px; font-weight: 700; border-top: 2px solid #111; border-bottom: none; }
      .empty { padding: 28px; text-align: center; color: #777; border: 1px dashed #ccc; border-radius: 5px; }
      footer { margin-top: 16px; padding-top: 8px; border-top: 1px solid #ddd; color: #888; font-size: 9.5px; display: flex; justify-content: space-between; }
    </style>
  </head>
  <body>
    <header>
      <div class="business">${esc(businessName)}</div>
      <div class="title">${esc(reportTitle(filter))}</div>
      <div class="meta">
        <span><b>Location:</b> ${esc(branchName)}</span>
        <span><b>Generated:</b> ${esc(generatedAt)}</span>
        <span><b>Products:</b> ${rows.length}</span>
        ${search ? `<span><b>Search:</b> “${esc(search)}”</span>` : ""}
      </div>
    </header>

    <div class="summary">
      <div class="card"><div class="n">${rows.length}</div><div class="l">Products listed</div></div>
      <div class="card"><div class="n">${fmtNum(totalUnits)}</div><div class="l">Total units</div></div>
      <div class="card"><div class="n">${counts.in_stock}</div><div class="l">In stock</div></div>
      <div class="card"><div class="n">${counts.low_stock}</div><div class="l">Low stock</div></div>
      <div class="card"><div class="n">${counts.out_of_stock}</div><div class="l">Out of stock</div></div>
    </div>

    ${rows.length === 0
      ? `<div class="empty">No products match this stock status.</div>`
      : `<table>
      <thead><tr>${columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
      <tbody>${body}</tbody>
      <tfoot>
        <tr>
          <td colspan="4">Total — ${rows.length} product${rows.length === 1 ? "" : "s"}</td>
          <td class="right">${fmtNum(totalUnits)}</td>
          <td colspan="2"></td>
        </tr>
      </tfoot>
    </table>`}

    <footer>
      <span>${esc(businessName)} · ${esc(reportTitle(filter))}</span>
      <span>Generated by StorePilot on ${esc(generatedAt)}</span>
    </footer>
  </body>
</html>`;

  openPrintWindow(html);
}

function reportTitle(filter: StockStatusFilter): string {
  return filter === "all"
    ? "Inventory Stock Report"
    : `Inventory Stock Report — ${STOCK_STATUS_FILTER_LABELS[filter]}`;
}

/** Suggested filename; the browser's Save-as-PDF dialog seeds from the title. */
export function stockReportFilename(filter: StockStatusFilter): string {
  const day = new Date().toISOString().slice(0, 10);
  return `inventory-${filter.replace(/_/g, "-")}-${day}`;
}

/**
 * Print an isolated document without navigating away.
 *
 * Same hidden-iframe approach as the receipt printer: a popup would be
 * blocked by default on most browsers, and printing the live page would drag
 * the app's own layout into the output.
 */
function openPrintWindow(html: string): void {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.srcdoc = html;

  const cleanup = () => {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  };

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      // Long enough for the print dialog to take its snapshot. Removing the
      // frame while the dialog is still reading it produces a blank page.
      setTimeout(cleanup, 1000);
    }
  };

  document.body.appendChild(iframe);
}

function fmtNum(n: number): string {
  const rounded = Math.round((n + Number.EPSILON) * 10000) / 10000;
  return Number.isInteger(rounded)
    ? rounded.toLocaleString()
    : rounded.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

/** Every value here is tenant-entered text going into an HTML document. */
function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
