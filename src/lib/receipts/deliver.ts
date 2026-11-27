"use client";

import type { ReceiptLogo } from "./logo";
import { buildReceiptPdf, receiptPdfFilename } from "./pdf";
import { whatsappUrl, type ReceiptPayload } from "./share";

/**
 * Getting the PDF receipt to the customer on WhatsApp, free.
 * ─────────────────────────────────────────────────────────────────────────────
 * A `wa.me` link can pre-type text but never attach a file, and the only way
 * to push a file to a number with no human tap is Meta's paid API, which we
 * don't use. So the PDF itself reaches the chat one of two ways:
 *
 *   1. The share sheet. `navigator.share({ files })` hands the real file to
 *      WhatsApp. Phones, tablets, Safari on Mac and Edge/Chrome on Windows.
 *
 *   2. Download + open the chat. Where there is no share sheet (Chrome on a
 *      Mac), the PDF is saved to the computer and WhatsApp opens on the
 *      customer's chat; the cashier attaches the file there.
 *
 * Both are built from the same bytes the cashier can print or download, and
 * neither uploads anything, so both work while the sale is still syncing.
 */

/** Can this browser attach a file to a share? Chrome on a Mac reports false. */
export function canShareFiles(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
    return false;
  }
  if (typeof navigator.canShare !== "function") return false;
  try {
    // Probing with a real file: Safari returns false for some types, and the
    // only honest way to know is to ask about the thing we'd actually send.
    const probe = new File([new Blob(["x"], { type: "application/pdf" })], "probe.pdf", {
      type: "application/pdf",
    });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

/** Save the receipt to the device. Works with no connection. */
export function downloadReceiptPdf(payload: ReceiptPayload, logo?: ReceiptLogo | null): void {
  const blob = buildReceiptPdf(payload, logo);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = receiptPdfFilename(payload);
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Freed on the next tick: revoking immediately races the download in Safari.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ShareOutcome =
  /** The share sheet opened and the user completed it. */
  | { kind: "shared" }
  /** The sheet opened and the user backed out. Not an error — say nothing. */
  | { kind: "cancelled" }
  /** No share sheet here; the caller should download and open the chat. */
  | { kind: "unsupported" };

/**
 * Hand the PDF to the OS share sheet.
 *
 * A cancelled share throws AbortError, which is a user decision rather than a
 * failure — reporting it as an error would put a red message on screen every
 * time someone changes their mind.
 */
export async function shareReceiptPdf(
  payload: ReceiptPayload,
  logo?: ReceiptLogo | null
): Promise<ShareOutcome> {
  if (!canShareFiles()) return { kind: "unsupported" };

  const file = new File([buildReceiptPdf(payload, logo)], receiptPdfFilename(payload), {
    type: "application/pdf",
  });

  try {
    // File only, no text: several targets (WhatsApp on iOS among them) send
    // the text as a separate message or drop the file when both are given.
    await navigator.share({ files: [file], title: `Receipt ${payload.ref}` });
    return { kind: "shared" };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { kind: "cancelled" };
    }
    return { kind: "unsupported" };
  }
}

/** The greeting pre-typed in the chat, above the attached PDF. No link. */
export function receiptGreeting(payload: ReceiptPayload): string {
  const who = payload.customerName ? `Hi ${payload.customerName.split(" ")[0]}, ` : "Hi, ";
  return `${who}here's your receipt from ${payload.businessName} (${payload.ref}).`;
}

/** Open WhatsApp on the customer's chat, ready for the PDF to be attached. */
export function openWhatsAppChat(payload: ReceiptPayload, phoneDigits?: string | null): void {
  window.open(
    whatsappUrl(receiptGreeting(payload), phoneDigits),
    "_blank",
    "noopener,noreferrer"
  );
}
