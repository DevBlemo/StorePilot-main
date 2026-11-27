"use client";

import { useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Printer, RotateCcw, Send, Wallet, X } from "lucide-react";
import type { OrderWithDetails } from "@/hooks/use-orders";
import { PriceAdjustmentNote } from "@/components/orders/price-adjustment-note";
import { receiptFromOrder } from "@/lib/receipts/from-order";
import { loadReceiptLogo, receiptLogoUrl, type ReceiptLogo } from "@/lib/receipts/logo";
import { printReceipt } from "@/lib/receipts/print";
import { useAuthStore } from "@/stores/auth-store";
import { cn } from "@/lib/utils/cn";

/**
 * One sale at the till, in full: what was bought, how it was paid, who
 * served whom, and anything that happened to it since (balance paid, refund,
 * cancellation, with the reasons). The footer holds what the cashier can do
 * next: share or print the receipt, collect what's owing, or refund.
 *
 * "Share receipt" hands over to the same Send receipt dialog the till shows
 * after a sale, so a receipt is sent the same way whenever it is sent.
 */

const money = (n: number) =>
  `GH₵ ${n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function methodLabel(method: string): string {
  const map: Record<string, string> = {
    cash: "Cash",
    mobile_money: "Mobile money",
    card: "Card",
    bank_transfer: "Bank transfer",
    credit: "Credit",
    cheque: "Cheque",
  };
  return map[method] ?? method.replace(/_/g, " ");
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleString("en-GH", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type PD = {
  tendered?: number;
  change_due?: number;
  kind?: string;
  reason?: string | null;
  void_reason?: string | null;
  voided_at?: string;
};

export function TransactionDetailSheet({
  open,
  onOpenChange,
  order,
  businessName,
  branchName,
  onShare,
  onCollect,
  onRefund,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  order: OrderWithDetails;
  businessName: string;
  branchName?: string | null;
  onShare: () => void;
  /** Set when the sale still has a balance owing. */
  onCollect?: () => void;
  /** Set when the person serving may refund this sale. */
  onRefund?: () => void;
}) {
  const orgSettings = useAuthStore((s) => s.organisation?.settings);
  const logoUrl = receiptLogoUrl(orgSettings);
  const [logo, setLogo] = useState<ReceiptLogo | null>(null);
  useEffect(() => {
    let live = true;
    void loadReceiptLogo(logoUrl).then((l) => live && setLogo(l));
    return () => {
      live = false;
    };
  }, [logoUrl]);

  const owing = order.status === "completed" ? Number(order.balance_due ?? 0) : 0;
  const paid = order.payments
    .filter((p) => p.status === "completed" && p.amount > 0)
    .reduce((s, p) => s + Number(p.amount), 0);
  const refunded = order.payments
    .filter((p) => p.amount < 0)
    .reduce((s, p) => s + Math.abs(Number(p.amount)), 0);

  const status =
    order.status === "completed"
      ? owing > 0.005
        ? { label: `Owes ${money(owing)}`, cls: "bg-warning-subtle text-warning" }
        : { label: "Paid", cls: "bg-success-subtle text-success" }
      : order.status === "refunded"
        ? { label: "Refunded", cls: "bg-warning-subtle text-warning" }
        : order.status === "voided"
          ? { label: "Cancelled", cls: "bg-danger-subtle text-destructive" }
          : { label: order.status, cls: "bg-muted text-muted-foreground" };

  const date = new Date(order.created_at);
  const when = `${date.toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" })} · ${date.toLocaleTimeString("en-GH", { hour: "2-digit", minute: "2-digit" })}`;
  const cashier = order.profiles
    ? `${order.profiles.first_name} ${order.profiles.last_name}`.trim()
    : null;

  function handlePrint() {
    printReceipt(
      receiptFromOrder(order, {
        businessName,
        branchName,
        header: orgSettings?.receipt_header,
        footer: orgSettings?.receipt_footer,
      }),
      logo
    );
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="sp-action-sheet-overlay fixed inset-0 z-50 bg-[var(--overlay)] backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          className={cn(
            "sp-action-sheet fixed inset-x-0 bottom-0 z-50 flex max-h-[94dvh] flex-col",
            "rounded-t-[28px] bg-background shadow-2xl outline-none",
            "md:w-full md:max-w-md md:rounded-[28px]"
          )}
        >
          {/* Header */}
          <div className="shrink-0 px-5 pt-3 md:px-6 md:pt-5">
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-foreground/15 md:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <DialogPrimitive.Title className="text-lg font-bold tracking-tight">
                    Sale #{order.id.slice(0, 8).toUpperCase()}
                  </DialogPrimitive.Title>
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", status.cls)}>
                    {status.label}
                  </span>
                </div>
                <DialogPrimitive.Description className="text-xs text-muted-foreground">
                  {when}
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* Body */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 scrollbar-thin md:px-6">
            {/* Money at a glance */}
            <div className="rounded-2xl bg-muted/60 p-4">
              <p className="text-xs text-muted-foreground">Total</p>
              <p className="text-2xl font-bold tabular-nums">{money(Number(order.total_amount))}</p>
              <div className="mt-2 space-y-1 text-sm">
                <Row label="Paid" value={money(paid)} />
                {owing > 0.005 && <Row label="Still owing" value={money(owing)} strong warn />}
                {refunded > 0.005 && <Row label="Refunded" value={`-${money(refunded)}`} />}
              </div>
            </div>

            {/* People */}
            <div className="space-y-1 text-sm">
              <Row label="Customer" value={order.customers?.name ?? "Walk-in"} />
              {order.customers?.phone && <Row label="Phone" value={order.customers.phone} />}
              {cashier && <Row label="Served by" value={cashier} />}
            </div>

            {/* Items */}
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Items ({order.order_items.length})
              </h3>
              <ul className="divide-y divide-border rounded-2xl border border-border">
                {order.order_items.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium break-words">{item.product_name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {Number(item.quantity)}
                        {item.unit_name ? ` ${item.unit_name}` : ""} × {money(Number(item.unit_price))}
                      </p>
                      <PriceAdjustmentNote metadata={item.metadata} />
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums">
                      {money(Number(item.total_amount))}
                    </p>
                  </li>
                ))}
              </ul>
              <div className="mt-2 space-y-1 px-1 text-sm">
                <Row label="Subtotal" value={money(Number(order.subtotal))} />
                {Number(order.discount_amount) > 0 && (
                  <Row label="Discount" value={`-${money(Number(order.discount_amount))}`} />
                )}
                {Number(order.tax_amount) > 0 && <Row label="Tax" value={money(Number(order.tax_amount))} />}
              </div>
            </section>

            {/* Payments */}
            {order.payments.length > 0 && (
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Payments
                </h3>
                <ul className="divide-y divide-border rounded-2xl border border-border">
                  {order.payments.map((p) => {
                    const pd = (p.provider_data ?? {}) as PD;
                    const isRefund = p.amount < 0 || p.status === "refunded";
                    const isCancelled = Boolean(pd.voided_at);
                    const note = isRefund
                      ? `Refund · ${shortDate(p.created_at)}`
                      : isCancelled
                        ? "Cancelled with the sale"
                        : pd.kind === "balance"
                          ? `Balance paid · ${shortDate(p.created_at)}`
                          : null;
                    const why = pd.reason || pd.void_reason;
                    return (
                      <li key={p.id} className="px-3 py-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{methodLabel(p.method)}</p>
                            {note && <p className="text-xs text-muted-foreground">{note}</p>}
                          </div>
                          <p
                            className={cn(
                              "shrink-0 text-sm font-semibold tabular-nums",
                              isRefund && "text-destructive",
                              isCancelled && "text-muted-foreground line-through"
                            )}
                          >
                            {isRefund ? "-" : ""}
                            {money(Math.abs(Number(p.amount)))}
                          </p>
                        </div>
                        {typeof pd.tendered === "number" && pd.tendered > 0 && !isRefund && (
                          <p className="text-xs text-muted-foreground tabular-nums">
                            Handed over {money(pd.tendered)}
                            {typeof pd.change_due === "number" && pd.change_due > 0
                              ? ` · change ${money(pd.change_due)}`
                              : ""}
                          </p>
                        )}
                        {why && <p className="text-xs text-muted-foreground break-words">Reason: {why}</p>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {order.notes && (
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Notes
                </h3>
                <p className="whitespace-pre-line break-words rounded-2xl bg-muted/60 px-3 py-2.5 text-sm">
                  {order.notes}
                </p>
              </section>
            )}
          </div>

          {/* Footer */}
          <div className="shrink-0 space-y-2 border-t border-border px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-6 md:pb-5">
            <button
              type="button"
              onClick={onShare}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition-transform active:scale-[0.98]"
            >
              <Send className="h-4 w-4" />
              Share receipt
            </button>
            <div className={cn("grid gap-2", onCollect || onRefund ? "grid-cols-2" : "grid-cols-1")}>
              <button
                type="button"
                onClick={handlePrint}
                className="flex h-11 items-center justify-center gap-2 rounded-full border border-border text-sm font-semibold transition-colors hover:bg-muted"
              >
                <Printer className="h-4 w-4" />
                Print
              </button>
              {onCollect ? (
                <button
                  type="button"
                  onClick={onCollect}
                  className="flex h-11 items-center justify-center gap-2 rounded-full border border-border text-sm font-semibold transition-colors hover:bg-muted"
                >
                  <Wallet className="h-4 w-4" />
                  Collect {money(owing)}
                </button>
              ) : onRefund ? (
                <button
                  type="button"
                  onClick={onRefund}
                  className="flex h-11 items-center justify-center gap-2 rounded-full border border-border text-sm font-semibold text-destructive transition-colors hover:bg-danger-subtle"
                >
                  <RotateCcw className="h-4 w-4" />
                  Refund
                </button>
              ) : null}
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Row({
  label,
  value,
  strong,
  warn,
}: {
  label: string;
  value: string;
  strong?: boolean;
  warn?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={cn(
          "text-right tabular-nums break-words",
          strong && "font-semibold",
          warn && "text-warning"
        )}
      >
        {value}
      </span>
    </div>
  );
}
