"use client";

import {
  formatCell,
  isNumericKind,
  type ReportDocument,
  type ReportScope,
  type ReportTable,
} from "./types";

/**
 * A ReportDocument as a PDF, for reading, printing and sharing.
 * ─────────────────────────────────────────────────────────────────────────────
 * Landscape A4: branded heading, the key figures as tiles, the summary
 * tables (half-width ones paired side by side), then each detail table on
 * its own pages. Headings repeat on every page, totals print once under the
 * last row, and every page carries the business name and its page number.
 *
 * jsPDF's built-in Helvetica has no cedi sign, so money in the tiles is
 * written with the currency code ("GHS 1,234.00").
 */

type RGB = [number, number, number];

function hexToRgb(hex: string | null | undefined, fallback: RGB): RGB {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return fallback;
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function inkOn([r, g, b]: RGB): RGB {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? [17, 24, 39] : [255, 255, 255];
}

export async function downloadReportPdf(
  doc: ReportDocument,
  scope: ReportScope,
  filename: string
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);

  const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = 36;
  const accent = hexToRgb(scope.accent, [63, 98, 18]);
  const onAccent = inkOn(accent);
  const muted: RGB = [107, 114, 128];
  const ink: RGB = [17, 24, 39];
  const cur = scope.currency || "GHS";

  /* ── Heading ── */
  let y = M;
  let textX = M;
  if (scope.logoDataUrl && scope.logoSize) {
    const k = Math.min(120 / scope.logoSize.width, 48 / scope.logoSize.height);
    try {
      pdf.addImage(scope.logoDataUrl, "JPEG", M, y, scope.logoSize.width * k, scope.logoSize.height * k);
      textX = M + scope.logoSize.width * k + 14;
    } catch {
      // A logo that won't embed shouldn't cost the owner their report.
    }
  }
  pdf.setTextColor(...ink);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(18);
  pdf.text(scope.businessName, textX, y + 16);
  pdf.setFontSize(11);
  pdf.setTextColor(...accent);
  pdf.text(doc.title, textX, y + 32);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(...muted);
  pdf.text(`${scope.branchName} · ${scope.period}`, textX, y + 46);
  pdf.setFontSize(8);
  [
    `Generated ${scope.generatedAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`,
    `by ${scope.generatedBy}`,
    ...(scope.filters.length ? [`Filters: ${scope.filters.join(" · ")}`] : []),
  ].forEach((line, i) => pdf.text(line, W - M, y + 16 + i * 11, { align: "right", maxWidth: W / 2 - M }));
  y += 62;
  pdf.setDrawColor(...accent);
  pdf.setLineWidth(1.5);
  pdf.line(M, y, W - M, y);
  y += 16;

  /* ── Key figures ── */
  const cols = 4;
  const gap = 10;
  const tw = (W - M * 2 - gap * (cols - 1)) / cols;
  const th = 46;
  doc.kpis.forEach((k, i) => {
    const x = M + (i % cols) * (tw + gap);
    const ty = y + Math.floor(i / cols) * (th + gap);
    pdf.setFillColor(247, 248, 245);
    pdf.setDrawColor(229, 231, 235);
    pdf.setLineWidth(0.6);
    pdf.roundedRect(x, ty, tw, th, 6, 6, "FD");
    pdf.setFontSize(8);
    pdf.setTextColor(...muted);
    pdf.text(k.label.toUpperCase(), x + 10, ty + 16, { maxWidth: tw - 20 });
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.setTextColor(...ink);
    const v = formatCell(k.value, k.kind ?? "text");
    pdf.text(k.kind === "money" && typeof k.value === "number" ? `${cur} ${v}` : v || "0", x + 10, ty + 35, {
      maxWidth: tw - 20,
    });
    pdf.setFont("helvetica", "normal");
  });
  y += Math.ceil(doc.kpis.length / cols) * (th + gap) + 6;
  pdf.setFontSize(8);
  pdf.setTextColor(...muted);
  for (const n of doc.notes ?? []) {
    pdf.text(n, M, y, { maxWidth: W - M * 2 });
    y += 12;
  }
  y += 4;

  /* ── Tables ── */
  const base = {
    theme: "grid" as const,
    showFoot: "lastPage" as const,
    showHead: "everyPage" as const,
    styles: { fontSize: 8, cellPadding: 4, textColor: ink, lineColor: [229, 231, 235] as RGB, lineWidth: 0.5 },
    headStyles: { fillColor: accent, textColor: onAccent, fontStyle: "bold" as const },
    footStyles: { fillColor: [243, 244, 246] as RGB, textColor: ink, fontStyle: "bold" as const },
    alternateRowStyles: { fillColor: [250, 250, 249] as RGB },
  };
  const lastY = () => (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  const heading = (title: string, at: number, x = M) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    pdf.setTextColor(...accent);
    pdf.text(title, x, at);
    pdf.setFont("helvetica", "normal");
  };

  function draw(t: ReportTable, startY: number, left: number, right: number, small = false): number {
    const greyRows = new Set(t.mutedRows ?? []);
    const columnStyles: Record<number, Record<string, unknown>> = {};
    t.columns.forEach((c, i) => {
      columnStyles[i] = {
        ...(isNumericKind(c.kind) ? { halign: "right" } : {}),
        ...(c.pdfWidth ? { cellWidth: c.pdfWidth } : {}),
      };
    });
    if (!t.rows.length) {
      pdf.setFontSize(8);
      pdf.setTextColor(...muted);
      pdf.text(t.empty ?? "Nothing to show for this period.", left, startY + 10);
      return startY + 16;
    }
    autoTable(pdf, {
      ...base,
      ...(small ? { styles: { ...base.styles, fontSize: 7, cellPadding: 3 } } : {}),
      startY,
      margin: { left, right, top: M, bottom: 40 },
      head: [t.columns.map((c) => c.header)],
      body: t.rows.map((r) => t.columns.map((c, j) => formatCell(r[j], c.kind))),
      foot: t.total ? [t.columns.map((c, j) => formatCell(t.total![j], c.kind))] : undefined,
      columnStyles,
      didParseCell: (data) => {
        if ((data.section === "head" || data.section === "foot") && isNumericKind(t.columns[data.column.index]?.kind)) {
          data.cell.styles.halign = "right";
        }
        if (data.section === "body" && greyRows.has(data.row.index)) data.cell.styles.textColor = [156, 163, 175];
      },
    });
    return lastY();
  }

  const summary = doc.tables.filter((t) => t.placement === "summary" && !t.excelOnly);
  const half = (W - M * 2 - 16) / 2;
  for (let i = 0; i < summary.length; i++) {
    const t = summary[i];
    const next = summary[i + 1];
    if (y > H - 110) {
      pdf.addPage();
      y = M;
    }
    if (t.half && next?.half) {
      heading(t.title, y + 6);
      heading(next.title, y + 6, M + half + 16);
      const a = draw(t, y + 12, M, M + half + 16);
      const b = draw(next, y + 12, M + half + 16, M);
      y = Math.max(a, b) + 22;
      i++;
    } else {
      heading(t.title, y + 6);
      y = draw(t, y + 12, M, M) + 22;
    }
  }

  for (const t of doc.tables.filter((x) => x.placement === "detail" && !x.excelOnly)) {
    pdf.addPage();
    heading(`${t.title} (${t.rows.length.toLocaleString("en-GH")})`, M);
    draw(t, M + 8, M, M, t.columns.length > 9);
  }

  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setFontSize(7);
    pdf.setTextColor(...muted);
    pdf.text(`${scope.businessName} · ${doc.title} · ${scope.period}`, M, H - 18);
    pdf.text(`Page ${i} of ${pages}`, W - M, H - 18, { align: "right" });
  }

  pdf.save(filename);
}
