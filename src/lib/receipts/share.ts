/**
 * Sending a receipt to the customer.
 * ─────────────────────────────────────────────────────────────────────────────
 * One normalised payload, built once at the till and once on the orders page,
 * so the receipt a customer gets over WhatsApp is the same document either
 * route produced it. Pure and client-safe: the till has to be able to do this
 * with no network at all.
 *
 * WHY WHATSAPP IS A DEEP LINK, NOT AN API CALL
 *
 * Sending through the WhatsApp Business API needs a Meta business account, a
 * verified sender, per-message fees and pre-approved message templates — a
 * receipt with live figures in it is exactly what template approval is
 * fussiest about. `wa.me` opens the cashier's own WhatsApp with the message
 * already typed, works on the counter tablet and the phone in their pocket,
 * costs nothing, and needs no onboarding. The trade is that the cashier taps
 * send. For a shop handing a phone across a counter that is the right trade.
 *
 * Email is the exception: it goes through the server, because the app already
 * has a rendered receipt template and Resend wired up, and because an emailed
 * receipt should look like a receipt rather than a wall of monospace text.
 */

export type ReceiptLine = {
  name: string;
  quantity: number;
  /** "Box", "Packet" — null for the product's base unit. */
  unitName?: string | null;
  unitPrice: number;
  total: number;
};

export type ReceiptPaymentLine = {
  method: string;
  amount: number;
  tendered?: number | null;
  change?: number | null;
};

export type ReceiptPayload = {
  /**
   * Server order id. Absent for a sale queued offline — which is precisely
   * why the text routes below never need one.
   */
  orderId?: string | null;
  /** Short human reference, e.g. "A1B2C3D4". */
  ref: string;
  businessName: string;
  branchName?: string | null;
  cashierName?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  occurredAt: Date;
  currency: string;
  lines: ReceiptLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  payments: ReceiptPaymentLine[];
  /** Still owed on a part-paid sale. Absent or 0 when paid in full. */
  balanceDue?: number | null;
  /** settings.receipt_header / receipt_footer, so a shop's own wording carries. */
  header?: string | null;
  footer?: string | null;
};

/* ── Money and labels ────────────────────────────────────────────────── */

const CURRENCY_SYMBOLS: Record<string, string> = {
  GHS: "GH₵",
  NGN: "₦",
  KES: "KSh",
  ZAR: "R",
  USD: "$",
  GBP: "£",
  EUR: "€",
};

export function currencySymbol(currency: string): string {
  const key = (currency ?? "").trim().toUpperCase();
  return CURRENCY_SYMBOLS[key] ?? currency ?? "";
}

function money(amount: number, currency: string): string {
  return `${currencySymbol(currency)}${amount.toFixed(2)}`;
}

/** "mobile_money" → "Mobile money". */
function methodLabel(method: string): string {
  const spaced = method.replace(/_/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/* ── Phone numbers ───────────────────────────────────────────────────── */

/**
 * Default international dialling code, inferred from the org's currency.
 *
 * A guess, and openly one — the resolved number is shown back to the cashier
 * before anything is sent, so a wrong guess is visible and correctable rather
 * than a message that silently goes nowhere. The alternative, making every
 * shop configure a country before they can send a receipt, would cost more
 * than it saves.
 */
const DIAL_CODES: Record<string, string> = {
  GHS: "233",
  NGN: "234",
  KES: "254",
  UGX: "256",
  TZS: "255",
  RWF: "250",
  ZMW: "260",
  ZAR: "27",
  XOF: "225",
  XAF: "237",
  USD: "1",
  GBP: "44",
};

export function defaultDialCode(currency: string): string | null {
  return DIAL_CODES[(currency ?? "").trim().toUpperCase()] ?? null;
}

/**
 * Put a number into the digits-only international form `wa.me` requires.
 *
 * This is where "seamless WhatsApp" is actually won or lost. Nobody at a
 * counter types +233 24 412 3456; they write it the way it is written on the
 * customer's card — 0244123456 — and a `wa.me/0244123456` link opens a chat
 * with nobody. Returns null rather than guessing when a local number arrives
 * and there is no country to attach it to.
 */
export function normalisePhone(
  raw: string,
  dialCode?: string | null
): string | null {
  const cleaned = (raw ?? "").replace(/[^\d+]/g, "");
  if (!cleaned) return null;

  // Shortest national subscriber number worth attaching a country code to.
  // Below this it is a half-typed number, and prefixing it would produce a
  // full-length international number that looks entirely plausible and
  // belongs to nobody.
  const MIN_NATIONAL_DIGITS = 7;

  let digits = cleaned;
  if (digits.startsWith("+")) {
    digits = digits.slice(1);
  } else if (digits.startsWith("00")) {
    // 00 is the other way of writing +, common on printed stationery.
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    // National format: drop the trunk 0 and attach the country code.
    if (!dialCode) return null;
    const national = digits.slice(1);
    if (national.length < MIN_NATIONAL_DIGITS) return null;
    digits = dialCode + national;
  } else if (dialCode && digits.length <= 10 && !digits.startsWith(dialCode)) {
    // A bare local number with the trunk 0 already left off.
    if (digits.length < MIN_NATIONAL_DIGITS) return null;
    digits = dialCode + digits;
  }

  if (!/^\d+$/.test(digits)) return null;
  // E.164 allows up to 15 digits; below 8 is too short to be a mobile number
  // anywhere we operate, and is far likelier to be a typo.
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

/** Pretty form for showing the resolved number back: "+233 24 412 3456". */
export function formatPhoneForDisplay(digits: string): string {
  return `+${digits}`;
}

/* ── The receipt as text ─────────────────────────────────────────────── */

/**
 * A receipt that reads well inside a chat bubble.
 *
 * Deliberately not a link. There is no public receipt page — /orders/[id]
 * needs an account in the org — so sending a URL would hand the customer
 * something they cannot open. The whole receipt travels in the message.
 *
 * WhatsApp renders *single asterisks* as bold; SMS and the clipboard show the
 * asterisks literally, which is a small price for the total standing out in
 * the medium that will carry most of these.
 */
export function buildReceiptText(payload: ReceiptPayload): string {
  const cur = payload.currency;
  const out: string[] = [];

  out.push(`*${payload.businessName}*`);
  if (payload.branchName) out.push(payload.branchName);
  if (payload.header?.trim()) out.push(payload.header.trim());
  out.push("");

  out.push(`Receipt: ${payload.ref}`);
  out.push(
    `Date: ${payload.occurredAt.toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })}`
  );
  if (payload.customerName) out.push(`Customer: ${payload.customerName}`);
  if (payload.cashierName) out.push(`Served by: ${payload.cashierName}`);
  out.push("");

  for (const line of payload.lines) {
    const unit = line.unitName ? ` ${line.unitName}` : "";
    out.push(
      `${line.name}\n  ${trimNumber(line.quantity)}${unit} × ${money(
        line.unitPrice,
        cur
      )} = ${money(line.total, cur)}`
    );
  }
  out.push("");

  out.push(`Subtotal: ${money(payload.subtotal, cur)}`);
  if (payload.discount > 0) out.push(`Discount: -${money(payload.discount, cur)}`);
  if (payload.tax > 0) out.push(`Tax: ${money(payload.tax, cur)}`);
  out.push(`*TOTAL: ${money(payload.total, cur)}*`);

  const paid = payload.payments.filter((p) => p.amount > 0);
  if (paid.length) {
    out.push("");
    for (const p of paid) {
      out.push(`${methodLabel(p.method)}: ${money(p.amount, cur)}`);
      if (typeof p.change === "number" && p.change > 0) {
        out.push(`  Change: ${money(p.change, cur)}`);
      }
    }
  }
  if (payload.balanceDue && payload.balanceDue > 0.005) {
    out.push(`*Balance owing: ${money(payload.balanceDue, cur)}*`);
  }

  out.push("");
  out.push(payload.footer?.trim() || "Thank you for your purchase!");

  return out.join("\n");
}

/** 2 → "2", 2.5 → "2.5". Keeps whole quantities from reading as "2.00". */
function trimNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4)));
}

/* ── Deep links ──────────────────────────────────────────────────────── */

/**
 * WhatsApp with the message pre-typed. Without a number it opens the contact
 * picker, which is the right fallback for a walk-in whose number nobody took.
 */
export function whatsappUrl(text: string, phoneDigits?: string | null): string {
  const encoded = encodeURIComponent(text);
  return phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encoded}`
    : `https://api.whatsapp.com/send?text=${encoded}`;
}

/**
 * `sms:` with a body. The `?&body=` form is the one that works on both iOS
 * and Android — iOS wants `&body=`, Android wants `?body=`, and this satisfies
 * each without breaking the other.
 */
export function smsUrl(text: string, phoneDigits?: string | null): string {
  return `sms:${phoneDigits ? `+${phoneDigits}` : ""}?&body=${encodeURIComponent(text)}`;
}
