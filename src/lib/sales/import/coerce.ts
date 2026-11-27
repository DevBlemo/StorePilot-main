/**
 * Turning spreadsheet cells into values the sales tables will accept.
 *
 * Everything here is pure and total: a cell it cannot read comes back as
 * null, never as a throw and never as a silently wrong number. The caller
 * decides whether a null is fatal for that row.
 */

import type { PaymentMethod } from "@/types/database";

/** What `read-excel-file` can hand back for a single cell. */
export type Cell = string | number | boolean | Date | null;

/* ── Numbers ─────────────────────────────────────────────────────────── */

/**
 * Read a money or quantity cell.
 *
 * Handles what people actually type into spreadsheets: currency symbols and
 * codes, thousands separators in either convention, and accounting-style
 * negatives in parentheses.
 */
export function coerceNumber(cell: Cell): number | null {
  if (cell === null || cell === undefined || cell === "") return null;
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  if (typeof cell === "boolean") return null;
  if (cell instanceof Date) return null;

  let text = String(cell).trim();
  if (!text) return null;

  // (1,234.56) is how spreadsheets write a negative.
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }

  // Currency symbols, ISO codes and stray spaces (including non-breaking).
  text = text
    .replace(/[₵$£€¥₦]/g, "")
    .replace(/\b(ghs|usd|gbp|eur|ngn|kes|zar)\b/gi, "")
    .replace(/[\s ]/g, "")
    .trim();

  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1);
  }

  // Decide which separator is the decimal point. Whichever appears last and
  // leaves 1–2 trailing digits is the decimal; the other is grouping.
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      text = text.replace(/\./g, "").replace(",", ".");
    } else {
      text = text.replace(/,/g, "");
    }
  } else if (lastComma !== -1) {
    // A lone comma is a decimal only when it splits off 1–2 digits
    // ("1,50"); otherwise it is grouping ("1,500").
    const after = text.length - lastComma - 1;
    text = after > 0 && after <= 2 ? text.replace(",", ".") : text.replace(/,/g, "");
  }

  // Strict first: what is left should now be a bare number.
  if (/^\d+(\.\d+)?$/.test(text)) {
    const value = Number(text);
    return negative ? -value : value;
  }

  // Otherwise pull out the numbers still embedded in it. Exactly one is a
  // number wearing a label ("130 cedis", "Qty 4") and is safe to read. Two or
  // more is something composite like "1x 130", and guessing which one is the
  // figure would be inventing money — stripping the non-digits would silently
  // turn that cell into 1130. Callers handle those through parseQuantityPrice.
  const tokens = text.match(/\d+(?:\.\d+)?/g);
  if (!tokens || tokens.length !== 1) return null;

  const value = Number(tokens[0]);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

/**
 * Read a cell that carries a quantity and a unit price together — "1x 130",
 * "2 × 250", "3 @ 45". Hand-kept sheets very often price a line this way in
 * one column instead of two.
 *
 * The leading number is taken as the quantity and the trailing one as the
 * unit price, which is the order every such sheet writes them in.
 */
export function parseQuantityPrice(
  cell: Cell
): { quantity: number; unitPrice: number } | null {
  if (typeof cell !== "string") return null;

  const text = cell
    .trim()
    .replace(/[₵$£€¥₦]/g, "")
    .replace(/\b(ghs|usd|gbp|eur|ngn|pcs|pieces|units?|qty)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const m = /^(\d+(?:\.\d+)?)\s*[x×*@]\s*([\d,.]+)$/i.exec(text);
  if (!m) return null;

  const quantity = Number(m[1]);
  const unitPrice = coerceNumber(m[2]);
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  if (unitPrice === null || unitPrice < 0) return null;

  return { quantity, unitPrice };
}

/* ── Dates ───────────────────────────────────────────────────────────── */

/**
 * Excel counts days from 1899-12-30 — two days behind 1900-01-01 because it
 * deliberately keeps Lotus 1-2-3's non-existent 29 Feb 1900.
 */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86_400_000;

/** Serials outside this band are far likelier to be a price than a date. */
const MIN_SERIAL = 20000; // ~1954
const MAX_SERIAL = 60000; // ~2064

export type DateOrder = "day-first" | "month-first";

/**
 * Work out whether a column of dates is DD/MM or MM/DD.
 *
 * Unresolvable one row at a time — 05/03 is legitimately either — so the
 * whole column votes. A single value with a first part above 12 settles it,
 * because no month is 13. With no evidence either way we take day-first,
 * which is the convention across the markets this runs in.
 */
export function detectDateOrder(cells: Cell[]): DateOrder {
  let dayFirstEvidence = 0;
  let monthFirstEvidence = 0;

  for (const cell of cells) {
    if (typeof cell !== "string") continue;
    const m = /^(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{2,4})/.exec(cell.trim());
    if (!m) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12 && b <= 12) dayFirstEvidence += 1;
    else if (b > 12 && a <= 12) monthFirstEvidence += 1;
  }

  if (monthFirstEvidence > dayFirstEvidence) return "month-first";
  return "day-first";
}

const MONTH_NAMES: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

/**
 * Read a date cell as a UTC instant.
 *
 * Deliberately anchored to midday UTC rather than midnight: a date-only cell
 * carries no timezone, and midnight lands on the previous day for anyone west
 * of UTC once the browser renders it, quietly shifting a sale into the wrong
 * day's takings.
 */
export function coerceDate(cell: Cell, order: DateOrder = "day-first"): Date | null {
  if (cell === null || cell === undefined || cell === "") return null;

  // read-excel-file already resolves properly date-formatted cells.
  if (cell instanceof Date) {
    return Number.isNaN(cell.getTime()) ? null : cell;
  }

  if (typeof cell === "number") {
    if (cell < MIN_SERIAL || cell > MAX_SERIAL) return null;
    return new Date(EXCEL_EPOCH_MS + cell * MS_PER_DAY);
  }

  if (typeof cell !== "string") return null;
  // Drop a leading weekday and any comma after it: "Tuesday, 30 December
  // 2025" is how a spreadsheet displays a date the moment someone formats it
  // for reading rather than for machines.
  const text = cell
    .trim()
    .replace(
      /^(mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat|sun)[a-z]*\.?,?\s*/i,
      ""
    )
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;

  // ISO first — unambiguous, so no ordering guesswork.
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(text);
  if (iso) {
    return buildDate(
      Number(iso[1]),
      Number(iso[2]) - 1,
      Number(iso[3]),
      Number(iso[4] ?? 12),
      Number(iso[5] ?? 0),
      Number(iso[6] ?? 0)
    );
  }

  // 15-Mar-2024, Mar 15 2024, 15 March 2024
  const named = /^(?:(\d{1,2})[\s\-/]+)?([a-z]{3,9})[\s\-/]+(?:(\d{1,2})[\s,]+)?(\d{2,4})$/i.exec(
    text
  );
  if (named) {
    const month = MONTH_NAMES[named[2].slice(0, 4).toLowerCase()] ?? MONTH_NAMES[named[2].slice(0, 3).toLowerCase()];
    if (month !== undefined) {
      const day = Number(named[1] ?? named[3]);
      if (Number.isFinite(day)) {
        return buildDate(expandYear(Number(named[4])), month, day, 12, 0, 0);
      }
    }
  }

  // Numeric, separator-agnostic, with an optional clock.
  const parts = /^(\d{1,4})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,4})(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(
    text
  );
  if (parts) {
    const hour = Number(parts[4] ?? 12);
    const minute = Number(parts[5] ?? 0);
    const second = Number(parts[6] ?? 0);

    // A four-digit leading group can only be a year.
    if (parts[1].length === 4) {
      return buildDate(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), hour, minute, second);
    }

    const a = Number(parts[1]);
    const b = Number(parts[2]);
    const year = expandYear(Number(parts[3]));

    // Impossible readings override the column's convention.
    let day: number;
    let month: number;
    if (a > 12) {
      day = a;
      month = b - 1;
    } else if (b > 12) {
      day = b;
      month = a - 1;
    } else if (order === "month-first") {
      day = b;
      month = a - 1;
    } else {
      day = a;
      month = b - 1;
    }
    return buildDate(year, month, day, hour, minute, second);
  }

  return null;
}

function expandYear(year: number): number {
  if (year >= 1000) return year;
  // A two-digit year in a sales history is this century unless that would put
  // it in the future, in which case it is the last one.
  const century = year <= 68 ? 2000 : 1900;
  return century + year;
}

function buildDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number
): Date | null {
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month, day, hour, minute, second));
  if (Number.isNaN(d.getTime())) return null;
  // Rejects 31 February and friends, which Date would roll into March.
  if (d.getUTCMonth() !== month || d.getUTCDate() !== day) return null;
  return d;
}

/* ── Payment methods ─────────────────────────────────────────────────── */

/**
 * Spellings mapped onto the payment_method enum. Ordered longest-first at
 * match time so "bank transfer" cannot be claimed by "bank".
 */
const PAYMENT_ALIASES: { match: string[]; method: PaymentMethod }[] = [
  {
    method: "mobile_money",
    match: [
      "mobile money", "mobilemoney", "mobile", "momo", "mo mo", "m pesa", "mpesa",
      "mtn", "mtn momo", "telecel", "vodafone", "vodafone cash", "airteltigo",
      "airtel", "tigo", "at money", "wallet", "e wallet",
    ],
  },
  {
    method: "bank_transfer",
    match: [
      "bank transfer", "banktransfer", "transfer", "bank", "wire", "wire transfer",
      "eft", "direct deposit", "deposit", "cheque", "check", "bank deposit",
    ],
  },
  {
    method: "store_credit",
    match: [
      "store credit", "storecredit", "credit note", "account", "on account",
      "credit", "loyalty", "points", "voucher",
    ],
  },
  {
    method: "card",
    match: [
      "card", "credit card", "debit card", "visa", "mastercard", "master card",
      "maestro", "amex", "pos", "pos terminal", "atm card",
    ],
  },
  { method: "cash", match: ["cash", "cash payment", "paid cash", "physical cash", "notes"] },
];

/**
 * Read a payment cell. Returns null when nothing matches, which the caller
 * turns into the org's default rather than a rejected row — an unrecognised
 * tender is not a reason to lose the sale.
 */
export function coercePaymentMethod(cell: Cell): PaymentMethod | null {
  if (cell === null || cell === undefined) return null;
  const text = String(cell)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;

  let best: { method: PaymentMethod; length: number } | null = null;
  for (const entry of PAYMENT_ALIASES) {
    for (const alias of entry.match) {
      if (text === alias) return entry.method;
      // Whole-word containment, so "card" does not match "cardamom".
      const pattern = new RegExp(`(^| )${alias.replace(/ /g, " ")}( |$)`);
      if (pattern.test(text) && (!best || alias.length > best.length)) {
        best = { method: entry.method, length: alias.length };
      }
    }
  }
  return best?.method ?? null;
}

/** Trim a cell to a non-empty string, or null. */
export function coerceText(cell: Cell): string | null {
  if (cell === null || cell === undefined) return null;
  if (cell instanceof Date) return cell.toISOString();
  const text = String(cell).trim();
  return text ? text : null;
}
