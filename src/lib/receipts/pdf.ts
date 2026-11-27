/**
 * The receipt as a real PDF file.
 * ─────────────────────────────────────────────────────────────────────────────
 * Written by hand rather than with a PDF library, for two reasons that both
 * come back to where this runs.
 *
 * The till has to keep working with the internet down. A dynamically imported
 * PDF library is a chunk that may never have been fetched when the connection
 * goes, and "your receipt needs the internet" is the one thing this app
 * promises it will not say. Bundling one eagerly instead puts ~350KB in front
 * of a counter tablet on a phone connection for a file most sales never make.
 *
 * And a thermal receipt is the easiest document PDF can express: one column of
 * monospace text, plus the shop's logo as a JPEG (which PDF embeds as-is). It
 * needs no embedded font and no layout engine —
 * Courier is one of the fourteen fonts every PDF reader already has, so the
 * whole file is a page, a content stream, and a font reference.
 *
 * The output deliberately mirrors what the thermal printer produces, so the
 * paper slip, the WhatsApp attachment and the emailed copy are the same
 * document rather than three renderings that can drift.
 */

import type { ReceiptLogo } from "./logo";
import type { ReceiptPayload } from "./share";

/* ── Page geometry ───────────────────────────────────────────────────── */

const MM_TO_PT = 72 / 25.4;
/** 80mm roll — the near-universal receipt printer width. */
const PAGE_WIDTH = 80 * MM_TO_PT;
const MARGIN = 10;
const FONT_SIZE = 10;
const LINE_HEIGHT = 12;
/** Courier advance width is exactly 0.6em at any size, which is what lets a
    column count be turned into a page width with no measuring. */
const CHAR_WIDTH = FONT_SIZE * 0.6;
const COLUMNS = Math.floor((PAGE_WIDTH - MARGIN * 2) / CHAR_WIDTH);
/** The logo's box at the top of the slip; it keeps its own proportions. */
const LOGO_MAX_W = 120;
const LOGO_MAX_H = 60;
const LOGO_GAP = 8;

/* ── Line model ──────────────────────────────────────────────────────── */

type Line = { text: string; bold?: boolean; centre?: boolean };

const RULE = "-".repeat(COLUMNS);
const DOUBLE_RULE = "=".repeat(COLUMNS);

/**
 * Lay a label and an amount out on one line with the gap in between, the way
 * a till slip does. Truncates the label rather than wrapping, so the figure on
 * the right never slides off the paper.
 */
function row(label: string, value: string): string {
  const room = COLUMNS - value.length - 1;
  const left = label.length > room ? label.slice(0, Math.max(0, room - 1)) + "…" : label;
  return left + " ".repeat(Math.max(1, COLUMNS - left.length - value.length)) + value;
}

function centre(text: string): string {
  if (text.length >= COLUMNS) return text.slice(0, COLUMNS);
  return " ".repeat(Math.floor((COLUMNS - text.length) / 2)) + text;
}

/** Break a long product name across lines instead of cutting it off. */
function wrap(text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const out: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line) {
      line = word.length > width ? word.slice(0, width) : word;
    } else if (line.length + 1 + word.length <= width) {
      line += ` ${word}`;
    } else {
      out.push(line);
      line = word.length > width ? word.slice(0, width) : word;
    }
  }
  if (line) out.push(line);
  return out;
}

function trimNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4)));
}

function methodLabel(method: string): string {
  const spaced = method.replace(/_/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Build the slip.
 *
 * Money is written with the ISO code rather than the symbol — "GHS 132.55".
 * Courier's built-in encoding has no cedi sign, and the alternative is
 * embedding a font subset into every receipt to render one glyph. Printed
 * receipts write the code anyway.
 */
export function receiptPdfLines(payload: ReceiptPayload): Line[] {
  const code = (payload.currency ?? "").trim().toUpperCase() || "";
  const money = (n: number) => `${n.toFixed(2)}`;
  const lines: Line[] = [];

  // ── Head ──
  lines.push({ text: DOUBLE_RULE });
  for (const l of wrap(payload.businessName.toUpperCase(), COLUMNS)) {
    lines.push({ text: centre(l), bold: true });
  }
  if (payload.branchName) {
    for (const l of wrap(payload.branchName, COLUMNS)) {
      lines.push({ text: centre(l) });
    }
  }
  if (payload.header?.trim()) {
    for (const l of wrap(payload.header.trim(), COLUMNS)) {
      lines.push({ text: centre(l) });
    }
  }
  lines.push({ text: DOUBLE_RULE });

  // ── Transaction ──
  const when = payload.occurredAt;
  const date = when.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const time = when.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  lines.push({ text: row(`Date: ${date}`, `Time: ${time}`) });
  lines.push({ text: `Receipt: ${payload.ref}` });
  if (payload.cashierName) lines.push({ text: `Cashier: ${payload.cashierName}` });
  if (payload.customerName) lines.push({ text: `Customer: ${payload.customerName}` });

  // ── Items ──
  lines.push({ text: RULE });
  lines.push({ text: row("QTY ITEM", `PRICE(${code})`) });
  lines.push({ text: RULE });

  for (const item of payload.lines) {
    const qty = trimNumber(item.quantity) + (item.unitName ? ` ${item.unitName}` : "");
    const amount = money(item.total);
    // Quantity and name share the left; the amount holds the right edge.
    const nameRoom = COLUMNS - amount.length - qty.length - 2;
    const wrapped = wrap(item.name, Math.max(8, nameRoom));
    lines.push({ text: row(`${qty} ${wrapped[0]}`, amount) });
    // Continuation lines indent under the name, not the quantity.
    for (const extra of wrapped.slice(1)) {
      lines.push({ text: " ".repeat(qty.length + 1) + extra });
    }
    // Unit price only earns a line when more than one was bought — for a
    // single item it just restates the amount beside it.
    if (item.quantity !== 1) {
      lines.push({
        text: " ".repeat(qty.length + 1) + `@ ${money(item.unitPrice)}`,
      });
    }
  }

  // ── Totals ──
  lines.push({ text: RULE });
  lines.push({ text: row("SUBTOTAL", money(payload.subtotal)) });
  if (payload.discount > 0) {
    lines.push({ text: row("DISCOUNT", `-${money(payload.discount)}`) });
  }
  if (payload.tax > 0) lines.push({ text: row("TAX", money(payload.tax)) });
  lines.push({ text: RULE });
  lines.push({ text: row(`TOTAL ${code}`, money(payload.total)), bold: true });
  lines.push({ text: RULE });

  // ── Payment ──
  for (const p of payload.payments.filter((x) => x.amount > 0)) {
    lines.push({ text: row(methodLabel(p.method).toUpperCase(), money(p.amount)) });
    if (typeof p.tendered === "number" && p.tendered > 0) {
      lines.push({ text: row("  TENDERED", money(p.tendered)) });
    }
    if (typeof p.change === "number" && p.change > 0) {
      lines.push({ text: row("  CHANGE", money(p.change)) });
    }
  }
  if (payload.balanceDue && payload.balanceDue > 0.005) {
    lines.push({ text: row("BALANCE OWING", money(payload.balanceDue)), bold: true });
  }

  // ── Foot ──
  lines.push({ text: DOUBLE_RULE });
  for (const l of wrap(payload.footer?.trim() || "Thank you for your purchase!", COLUMNS)) {
    lines.push({ text: centre(l) });
  }
  lines.push({ text: DOUBLE_RULE });

  return lines;
}

/* ── PDF encoding ────────────────────────────────────────────────────── */

/**
 * Fold text down to what Courier's built-in encoding can actually draw.
 *
 * Anything outside it renders as a wrong glyph or nothing at all, and a
 * receipt showing "TOTAL <box>132.55" is worse than one showing the ISO code.
 * Currency symbols are the common case — those are replaced upstream — so
 * this is the backstop for names and notes a shop typed themselves.
 */
function toLatin1(text: string): string {
  const replacements: Record<string, string> = {
    "₵": "GHS", "₦": "NGN", "₹": "INR", "€": "EUR", "£": "GBP",
    "—": "-", "–": "-", "‘": "'", "’": "'", "“": '"', "”": '"',
    "…": "...", "•": "*", "×": "x", "·": "-", "₮": "MNT", "₨": "Rs",
  };
  let out = "";
  for (const ch of text) {
    if (replacements[ch] !== undefined) {
      out += replacements[ch];
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    // Printable ASCII and the Latin-1 supplement are safe; the rest is not
    // worth guessing at, so it becomes a placeholder rather than mojibake.
    out += code >= 32 && code <= 255 ? ch : "?";
  }
  return out;
}

/** Escape the three characters that are structural inside a PDF string. */
function pdfString(text: string): string {
  return toLatin1(text)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

/**
 * Assemble the file.
 *
 * A PDF is a set of numbered objects followed by a cross-reference table of
 * their byte offsets. Those offsets are what makes this fiddly to hand-write
 * and why the body is built as an array first: every object's position is
 * measured from the bytes actually emitted, never computed in advance.
 */
export function buildReceiptPdf(payload: ReceiptPayload, logo?: ReceiptLogo | null): Blob {
  const lines = receiptPdfLines(payload);

  // The shop's logo, centred above the name, scaled into its box.
  let logoW = 0;
  let logoH = 0;
  if (logo) {
    const scale = Math.min(LOGO_MAX_W / logo.width, LOGO_MAX_H / logo.height);
    logoW = logo.width * scale;
    logoH = logo.height * scale;
  }
  const logoBlock = logo ? logoH + LOGO_GAP : 0;
  const pageHeight = MARGIN * 2 + logoBlock + lines.length * LINE_HEIGHT;

  // Content stream. Courier for the body, Courier-Bold where a line is
  // marked — the business name and the total, which is what anyone glances
  // at first on a receipt.
  const ops: string[] = [];
  if (logo) {
    const x = (PAGE_WIDTH - logoW) / 2;
    const top = pageHeight - MARGIN - logoH;
    ops.push(`q ${logoW.toFixed(2)} 0 0 ${logoH.toFixed(2)} ${x.toFixed(2)} ${top.toFixed(2)} cm /Im1 Do Q`);
  }
  ops.push("BT");
  let y = pageHeight - MARGIN - logoBlock - FONT_SIZE;
  let currentFont = "";
  for (const line of lines) {
    const font = line.bold ? "/F2" : "/F1";
    if (font !== currentFont) {
      ops.push(`${font} ${FONT_SIZE} Tf`);
      currentFont = font;
    }
    ops.push(`1 0 0 1 ${MARGIN.toFixed(2)} ${y.toFixed(2)} Tm`);
    ops.push(`(${pdfString(line.text)}) Tj`);
    y -= LINE_HEIGHT;
  }
  ops.push("ET");
  const content = ops.join("\n");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH.toFixed(2)} ${pageHeight.toFixed(
      2
    )}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >>${
      logo ? " /XObject << /Im1 7 0 R >>" : ""
    } >> /Contents 4 0 R >>`,
    `<< /Length ${byteLength(content)} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>",
  ];
  if (logo) {
    // The JPEG goes in untouched: /DCTDecode is JPEG, so every PDF reader
    // decodes it itself. One char per byte, matching the Latin-1 output.
    let jpeg = "";
    const CHUNK = 8192;
    for (let i = 0; i < logo.jpeg.length; i += CHUNK) {
      jpeg += String.fromCharCode(...logo.jpeg.subarray(i, i + CHUNK));
    }
    objects.push(
      `<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>` +
        `\nstream\n${jpeg}\nendstream`
    );
  }

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n`;
  // Object 0 is always the head of the free list, with this exact form.
  pdf += "0000000000 65535 f \n";
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xrefOffset}\n%%EOF\n`;

  // Latin-1, not UTF-8: the strings above are already folded to single-byte
  // characters, and encoding them as UTF-8 would push accented letters to two
  // bytes — shifting every offset in the table that was just written.
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return new Blob([bytes], { type: "application/pdf" });
}

/** Byte length under the Latin-1 encoding used on the way out. */
function byteLength(text: string): number {
  return text.length;
}

/** "Receipt-A1B2C3D4.pdf" — what the customer sees in their chat. */
export function receiptPdfFilename(payload: ReceiptPayload): string {
  const ref = payload.ref.replace(/[^A-Za-z0-9]/g, "") || "receipt";
  return `Receipt-${ref}.pdf`;
}
