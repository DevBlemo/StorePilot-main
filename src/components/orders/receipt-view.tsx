"use client";

import { useRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Printer, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import type { OrderWithDetails } from "@/hooks/use-orders";
import { receiptLogoUrl } from "@/lib/receipts/logo";
import { useAuthStore } from "@/stores/auth-store";

interface ReceiptViewProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  order: OrderWithDetails;
  businessName: string;
  /** Extra buttons for the footer, beside Print (e.g. Refund at the till). */
  actions?: React.ReactNode;
}

/**
 * Receipt preview — a bottom sheet on phones, a centred card from md up
 * (.sp-action-sheet in globals.css). Header, paper and footer are separate
 * rows, so the close button can never sit on top of Print again, and the
 * footer stays put while a long receipt scrolls.
 */
export function ReceiptView({
  open,
  onOpenChange,
  order,
  businessName,
  actions,
}: ReceiptViewProps) {
  const receiptRef = useRef<HTMLDivElement>(null);
  const logoUrl = useAuthStore((s) => receiptLogoUrl(s.organisation?.settings));

  function handlePrint() {
    if (!receiptRef.current) return;

    const html = `<!doctype html>
<html>
  <head>
    <title>Receipt</title>
    <style>
      * { box-sizing: border-box; }
      body { font-family: 'Courier New', monospace; font-size: 12px; width: 280px; margin: 0 auto; padding: 10px; color: #000; }
      h2 { margin: 0; font-size: 16px; text-align: center; }
      .receipt-logo { display: block; margin: 0 auto 6px; max-width: 160px; max-height: 80px; }
      p { margin: 2px 0; }
      .text-center { text-align: center; }
      .font-bold, .font-medium { font-weight: bold; }
      .text-sm { font-size: 13px; }
      .text-xs { font-size: 11px; }
      .text-\\[10px\\] { font-size: 10px; }
      .flex { display: flex; }
      .justify-between { justify-content: space-between; }
      .space-y-0\\.5 > * + * { margin-top: 2px; }
      .space-y-1 > * + * { margin-top: 4px; }
      .space-y-2 > * + * { margin-top: 8px; }
      .my-1 { margin-top: 4px; margin-bottom: 4px; }
      .my-2 { margin-top: 8px; margin-bottom: 8px; }
      .border-t { border-top: 1px dashed #666; }
      .capitalize { text-transform: capitalize; }
      .text-gray-500, .text-gray-600 { color: #555; }
      @media print { body { width: 100%; } }
    </style>
  </head>
  <body>${receiptRef.current.innerHTML}</body>
</html>`;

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
        setTimeout(cleanup, 1000);
      }
    };

    document.body.appendChild(iframe);
  }

  const cashierName = order.profiles
    ? `${order.profiles.first_name} ${order.profiles.last_name}`
    : "Cashier";
  const date = new Date(order.created_at);
  const dateStr = date.toLocaleDateString("en-GH", {
    year: "numeric", month: "short", day: "numeric",
  });
  const timeStr = date.toLocaleTimeString("en-GH", {
    hour: "2-digit", minute: "2-digit",
  });

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="sp-action-sheet-overlay fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          className={cn(
            "sp-action-sheet fixed inset-x-0 bottom-0 z-50 flex max-h-[94dvh] flex-col",
            "rounded-t-[28px] bg-background shadow-2xl outline-none",
            "md:w-full md:max-w-md md:rounded-[28px]"
          )}
        >
          {/* Header: title on the left, close on the right, nothing else —
              actions live in the footer. */}
          <div className="shrink-0 px-5 pt-3 md:px-6 md:pt-5">
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-foreground/15 md:hidden" />
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <DialogPrimitive.Title className="text-lg font-bold tracking-tight text-foreground">
                  Receipt
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="truncate text-xs text-muted-foreground">
                  #{order.id.slice(0, 8).toUpperCase()} · {dateStr} · {timeStr}
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                aria-label="Close receipt"
              >
                <X className="h-5 w-5" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* The paper, on a tray — scrolls on its own. */}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 md:px-6">
            <div className="rounded-2xl bg-muted/60 p-3 sm:p-4">
        {/* Receipt content — styled like a thermal receipt */}
        <div
          ref={receiptRef}
          className="light mx-auto max-w-[320px] bg-white text-black p-4 rounded-md shadow-sm font-mono text-xs space-y-2"
        >
          {/* Header */}
          <div className="text-center">
            {logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- copied verbatim into the print iframe
              <img
                src={logoUrl}
                alt=""
                className="receipt-logo mx-auto mb-1.5 max-h-20 max-w-[160px] object-contain"
              />
            )}
            <h2 className="text-sm font-bold">{businessName}</h2>
            <p className="text-[10px] text-gray-500">Thank you for your purchase!</p>
          </div>

          <div className="border-t border-dashed border-gray-400 my-2" />

          {/* Order info */}
          <div className="space-y-0.5">
            <div className="flex justify-between">
              <span>Date:</span>
              <span>{dateStr} {timeStr}</span>
            </div>
            <div className="flex justify-between">
              <span>Cashier:</span>
              <span>{cashierName}</span>
            </div>
            {order.customers?.name && (
              <div className="flex justify-between">
                <span>Customer:</span>
                <span>{order.customers.name}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Order #:</span>
              <span>{order.id.slice(0, 8).toUpperCase()}</span>
            </div>
          </div>

          <div className="border-t border-dashed border-gray-400 my-2" />

          {/* Items */}
          <div className="space-y-1">
            {order.order_items.map((item) => (
              <div key={item.id}>
                <p className="font-medium">{item.product_name}</p>
                <div className="flex justify-between text-gray-600">
                  <span>
                    {item.quantity}
                    {item.unit_name ? ` ${item.unit_name}` : ""} x{" "}
                    {item.unit_price.toFixed(2)}
                  </span>
                  <span>{item.total_amount.toFixed(2)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-dashed border-gray-400 my-2" />

          {/* Totals */}
          <div className="space-y-0.5">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{order.subtotal.toFixed(2)}</span>
            </div>
            {order.discount_amount > 0 && (
              <div className="flex justify-between">
                <span>Discount</span>
                <span>-{order.discount_amount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Tax</span>
              <span>{order.tax_amount.toFixed(2)}</span>
            </div>
            <div className="border-t border-dashed border-gray-400 my-1" />
            <div className="flex justify-between text-sm font-bold">
              <span>TOTAL</span>
              <span>{order.currency} {order.total_amount.toFixed(2)}</span>
            </div>
          </div>

          {/* Payment */}
          {order.payments.length > 0 && (
            <>
              <div className="border-t border-dashed border-gray-400 my-2" />
              <div className="space-y-0.5">
                {order.payments.filter(p => p.amount > 0 && p.status !== "failed").map((p) => {
                  // POS cash payments record tendered/change in provider_data
                  // (older orders have {} — lines simply don't render).
                  const pd = (p.provider_data ?? {}) as Record<string, unknown>;
                  const tendered = typeof pd.tendered === "number" ? pd.tendered : null;
                  const change = typeof pd.change_due === "number" ? pd.change_due : null;
                  return (
                    <div key={p.id}>
                      <div className="flex justify-between">
                        <span className="capitalize">
                          {p.method.replace("_", " ")}
                          {pd.kind === "balance" &&
                            ` (paid ${new Date(p.created_at).toLocaleDateString("en-GH", { day: "numeric", month: "short" })})`}
                        </span>
                        <span>{p.amount.toFixed(2)}</span>
                      </div>
                      {tendered !== null && change !== null && change > 0 && (
                        <>
                          <div className="flex justify-between text-gray-500">
                            <span>Total Cash Paid</span>
                            <span>{tendered.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between text-gray-500">
                            <span>Change</span>
                            <span>{change.toFixed(2)}</span>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {order.status === "completed" && Number(order.balance_due ?? 0) > 0.005 && (
            <div className="mt-1 flex justify-between text-sm font-bold">
              <span>BALANCE OWING</span>
              <span>{order.currency} {Number(order.balance_due).toFixed(2)}</span>
            </div>
          )}

          <div className="border-t border-dashed border-gray-400 my-2" />

          {/* Footer */}
          <div className="text-center text-[10px] text-gray-500 space-y-0.5">
            <p>Thank you for your purchase!</p>
            <p>Powered by StorePilot</p>
          </div>
        </div>
            </div>
          </div>

          {/* Footer: always in reach, clear of the phone's home bar. */}
          <div className="shrink-0 border-t border-border px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-6 md:pb-5">
            <div className={cn("grid gap-2", actions ? "grid-cols-2" : "grid-cols-1")}>
              {actions}
              <button
                type="button"
                onClick={handlePrint}
                className={cn(
                  "flex h-12 items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition-transform active:scale-[0.98]",
                  actions && "order-last"
                )}
              >
                <Printer className="h-4 w-4" />
                Print receipt
              </button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
