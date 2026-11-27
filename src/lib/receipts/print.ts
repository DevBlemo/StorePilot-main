"use client";

import type { ReceiptLogo } from "./logo";
import { buildReceiptText, type ReceiptPayload } from "./share";

/**
 * Print the receipt on the counter's thermal printer.
 *
 * Prints the same text that goes out over WhatsApp, in a monospace column
 * sized for 80mm paper — so what the customer reads on their phone and what
 * comes out of the printer are the same document, not two renderings that can
 * drift apart.
 *
 * The hidden-iframe approach is the one already proven in ReceiptView: it
 * avoids a popup blocker, doesn't navigate the till away from the sale, and
 * cleans up after itself.
 */
export function printReceipt(payload: ReceiptPayload, logo?: ReceiptLogo | null): void {
  if (typeof document === "undefined") return;

  // The text carries *asterisks* for WhatsApp's benefit; on paper they are
  // just noise, so they come out and the emphasis is dropped.
  const body = buildReceiptText(payload).replace(/\*/g, "");

  const html = `<!doctype html>
<html>
  <head>
    <title>Receipt ${escapeHtml(payload.ref)}</title>
    <style>
      @page { margin: 6mm; }
      body {
        font-family: 'Courier New', Courier, monospace;
        font-size: 12px;
        line-height: 1.45;
        width: 72mm;
        margin: 0 auto;
        color: #000;
      }
      .logo { display: block; margin: 0 auto 6px; max-width: 42mm; max-height: 21mm; }
      pre { white-space: pre-wrap; word-break: break-word; margin: 0; font: inherit; }
      @media print { body { width: 100%; } }
    </style>
  </head>
  <body>${logo ? `<img class="logo" src="${logo.dataUrl}" alt="" />` : ""}<pre>${escapeHtml(body)}</pre></body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.srcdoc = html;

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.parentNode?.removeChild(iframe), 1000);
    }
  };

  document.body.appendChild(iframe);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
