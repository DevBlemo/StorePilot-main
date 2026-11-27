"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Loader2, Plus, Trash2, Undo2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { editCompletedSale } from "@/lib/orders/edit-actions";
import { methodLabel } from "@/lib/sales/report/data";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils/cn";

type SaleLine = {
  id: string;
  product_name: string;
  quantity: number;
  unit_name?: string | null;
  unit_price: number;
  discount_amount: number;
  tax_amount: number;
};
type SalePayment = {
  id: string;
  method: string;
  amount: number;
  status: string;
  provider_data?: unknown;
};

interface EditSaleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: {
    id: string;
    customer_id?: string | null;
    subtotal: number;
    discount_amount: number;
    tax_amount: number;
    total_amount: number;
    order_items: SaleLine[];
    payments: SalePayment[];
  };
  /** Methods the business takes; the sale's own are always offered too. */
  enabledMethods: string[];
}

export function EditSaleDialog({ open, onOpenChange, order, enabledMethods }: EditSaleDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {/* Remounted on each open, so it always starts from the saved sale. */}
        {open && (
          <EditForm order={order} enabledMethods={enabledMethods} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

const money = (n: number) => `GH₵ ${n.toFixed(2)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (s: string) => {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : NaN;
};

type LineDraft = { quantity: string; price: string; discount: string; removed: boolean };
type PaymentDraft = { key: string; id?: string; method: string; amount: string; removed: boolean };

function EditForm({
  order,
  enabledMethods,
  onDone,
}: {
  order: EditSaleDialogProps["order"];
  enabledMethods: string[];
  onDone: () => void;
}) {
  const queryClient = useQueryClient();

  const originalPayments = useMemo(
    () => order.payments.filter((p) => p.status === "completed" && Number(p.amount) > 0),
    [order.payments]
  );
  const originalLineDiscounts = order.order_items.reduce((s, i) => s + Number(i.discount_amount), 0);
  const originalSaleDiscount = round2(Math.max(0, Number(order.discount_amount) - originalLineDiscounts));

  const [lines, setLines] = useState<Record<string, LineDraft>>(() =>
    Object.fromEntries(
      order.order_items.map((i) => [
        i.id,
        {
          quantity: String(Number(i.quantity)),
          price: String(Number(i.unit_price)),
          discount: String(Number(i.discount_amount)),
          removed: false,
        },
      ])
    )
  );
  const [saleDiscount, setSaleDiscount] = useState(String(originalSaleDiscount));
  const [payments, setPayments] = useState<PaymentDraft[]>(() =>
    originalPayments.map((p) => ({
      key: p.id,
      id: p.id,
      method: p.method,
      amount: String(Number(p.amount)),
      removed: false,
    }))
  );
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const methods = useMemo(
    () => [...new Set([...enabledMethods, ...originalPayments.map((p) => p.method)])],
    [enabledMethods, originalPayments]
  );

  function patchLine(id: string, patch: Partial<LineDraft>) {
    setLines((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }
  function patchPayment(key: string, patch: Partial<PaymentDraft>) {
    setPayments((prev) => prev.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  }

  /* ── The same sums the database does, so the preview is what gets saved. ── */
  const lineChanged = (i: SaleLine, d: LineDraft) =>
    d.removed ||
    num(d.quantity) !== Number(i.quantity) ||
    num(d.price) !== Number(i.unit_price) ||
    num(d.discount) !== Number(i.discount_amount);

  const anyLineChanged = order.order_items.some((i) => lineChanged(i, lines[i.id]));
  const saleDiscountN = num(saleDiscount);
  const saleDiscountChanged = round2(saleDiscountN) !== originalSaleDiscount;

  let lineProblem: string | null = null;
  let subtotal = 0;
  let lineDiscounts = 0;
  let tax = 0;
  for (const i of order.order_items) {
    const d = lines[i.id];
    if (d.removed) continue;
    const q = num(d.quantity);
    const p = num(d.price);
    const disc = num(d.discount);
    if (!(q > 0)) lineProblem ??= `Enter a quantity above zero for ${i.product_name}, or remove it.`;
    else if (!(p > 0)) lineProblem ??= `Enter a price above zero for ${i.product_name}.`;
    else if (!(disc >= 0) || disc > q * p) lineProblem ??= `Check the discount on ${i.product_name}.`;
    if (lineProblem) continue;
    const oldNet = Number(i.quantity) * Number(i.unit_price) - Number(i.discount_amount);
    const rate = oldNet > 0 ? Number(i.tax_amount) / oldNet : 0;
    subtotal += q * p;
    lineDiscounts += disc;
    tax += (q * p - disc) * rate;
  }
  const keptLines = order.order_items.filter((i) => !lines[i.id].removed).length;
  if (keptLines === 0) lineProblem = "A sale needs at least one item. To undo the whole sale, cancel it.";
  if (!lineProblem && (!(saleDiscountN >= 0) || saleDiscountN > subtotal - lineDiscounts)) {
    lineProblem = "Check the discount on the sale.";
  }

  // Unchanged sales keep their stored total: nothing was recalculated.
  const newTotal =
    anyLineChanged || saleDiscountChanged
      ? Math.max(0, round2(subtotal - lineDiscounts - saleDiscountN + tax))
      : Number(order.total_amount);

  const activePayments = payments.filter((p) => !p.removed);
  const paid = round2(activePayments.reduce((s, p) => s + (num(p.amount) || 0), 0));
  const difference = round2(newTotal - paid);
  const short = difference > 0.05;
  const over = difference < -0.05;
  const paymentProblem = activePayments.some((p) => !(num(p.amount) > 0))
    ? "Enter an amount above zero for each payment, or remove it."
    : null;

  const changedPayments = payments.flatMap((p) => {
    const before = p.id ? originalPayments.find((o) => o.id === p.id) : undefined;
    if (p.removed) return p.id ? [{ id: p.id, method: p.method, amount: 0 }] : [];
    const amount = round2(num(p.amount));
    if (before && amount === round2(Number(before.amount)) && p.method === before.method) return [];
    return [{ ...(p.id ? { id: p.id } : {}), method: p.method, amount }];
  });

  const hasChanges = anyLineChanged || saleDiscountChanged || changedPayments.length > 0;
  const reasonOk = reason.trim().length >= 3;
  const noCustomerShort = short && !order.customer_id;
  const canSave =
    hasChanges && reasonOk && !lineProblem && !paymentProblem && !over && !noCustomerShort && !saving;

  /**
   * The usual follow-on to a corrected line. Short: the last payment goes up.
   * Over: comes off the last payment, then the one before it, so no payment
   * ever goes below zero; one brought to nothing is removed.
   */
  function matchPayments() {
    if (difference > 0) {
      const last = activePayments[activePayments.length - 1];
      if (last) {
        patchPayment(last.key, { amount: String(round2((num(last.amount) || 0) + difference)) });
      } else {
        setPayments((prev) => [
          ...prev,
          { key: crypto.randomUUID(), method: methods[0] ?? "cash", amount: String(difference), removed: false },
        ]);
      }
      return;
    }
    let toTakeOff = -difference;
    const next = [...payments];
    for (let k = next.length - 1; k >= 0 && toTakeOff > 0; k--) {
      if (next[k].removed) continue;
      const amount = num(next[k].amount) || 0;
      const off = Math.min(amount, toTakeOff);
      toTakeOff = round2(toTakeOff - off);
      next[k] =
        round2(amount - off) > 0
          ? { ...next[k], amount: String(round2(amount - off)) }
          : { ...next[k], removed: true };
    }
    // A payment added in this window and emptied just goes.
    setPayments(next.filter((p) => p.id || !p.removed));
  }

  async function save() {
    setSaving(true);
    const result = await editCompletedSale({
      order_id: order.id,
      items: order.order_items
        .filter((i) => lineChanged(i, lines[i.id]))
        .map((i) => ({
          id: i.id,
          quantity: num(lines[i.id].quantity),
          unit_price: num(lines[i.id].price),
          discount_amount: num(lines[i.id].discount),
          remove: lines[i.id].removed,
        })),
      order_discount: saleDiscountChanged ? round2(saleDiscountN) : null,
      payments: changedPayments,
      reason: reason.trim(),
    });
    setSaving(false);

    if (!result.ok) {
      toast.error("Couldn't change the sale", { description: result.error });
      return;
    }

    // Lines, payments, stock, customer balances, profit and reports all moved.
    void queryClient.invalidateQueries();

    toast.success("Sale corrected", {
      description: [
        result.total !== result.previous_total
          ? `Total is now ${money(result.total)} (was ${money(result.previous_total)}).`
          : null,
        result.balance_due > 0 ? `${money(result.balance_due)} now owing.` : null,
        result.stock_moved ? "Stock updated." : null,
        result.shift_closed ? "This sale's shift was already closed, so its cash count stays as recorded." : null,
      ]
        .filter(Boolean)
        .join(" "),
    });
    onDone();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit sale</DialogTitle>
        <DialogDescription>
          Correct what was keyed in. This changes your records only: no money is sent or taken, and
          stock moves by the difference. The change is logged with your name and reason.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-5">
        {/* Items */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Items</h3>
          {order.order_items.map((i) => {
            const d = lines[i.id];
            const net = (num(d.quantity) || 0) * (num(d.price) || 0) - (num(d.discount) || 0);
            return (
              <div key={i.id} className={cn("space-y-2 rounded-lg border p-3", d.removed && "bg-muted/50")}>
                <div className="flex items-center justify-between gap-2">
                  <p className={cn("min-w-0 break-words text-sm font-medium", d.removed && "text-muted-foreground line-through")}>
                    {i.product_name}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={cn("shrink-0", !d.removed && "text-destructive")}
                    onClick={() => patchLine(i.id, { removed: !d.removed })}
                  >
                    {d.removed ? <Undo2 className="mr-1.5 h-3.5 w-3.5" /> : <Trash2 className="mr-1.5 h-3.5 w-3.5" />}
                    {d.removed ? "Put back" : "Remove"}
                  </Button>
                </div>
                {!d.removed && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Quantity{i.unit_name ? ` (${i.unit_name})` : ""}
                      </Label>
                      <Input type="number" min="0" step="any" value={d.quantity}
                        onChange={(e) => patchLine(i.id, { quantity: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Price each</Label>
                      <Input type="number" min="0" step="0.01" value={d.price}
                        onChange={(e) => patchLine(i.id, { price: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Discount</Label>
                      <Input type="number" min="0" step="0.01" value={d.discount}
                        onChange={(e) => patchLine(i.id, { discount: e.target.value })} />
                    </div>
                  </div>
                )}
                {!d.removed && (
                  <p className="text-right text-xs text-muted-foreground">Line total {money(net)}</p>
                )}
              </div>
            );
          })}

          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="saleDiscount" className="text-sm">Discount on the whole sale</Label>
            <Input id="saleDiscount" type="number" min="0" step="0.01" className="w-32"
              value={saleDiscount} onChange={(e) => setSaleDiscount(e.target.value)} />
          </div>
        </section>

        <Separator />

        {/* Payments */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Payments</h3>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setPayments((prev) => [
                  ...prev,
                  { key: crypto.randomUUID(), method: methods[0] ?? "cash", amount: "", removed: false },
                ])
              }
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Add payment
            </Button>
          </div>
          {payments.length === 0 && (
            <p className="text-sm text-muted-foreground">No payments recorded.</p>
          )}
          {payments.map((p) => (
            <div key={p.key} className="flex items-center gap-2">
              {p.removed ? (
                <p className="flex-1 text-sm text-muted-foreground line-through">
                  {methodLabel(p.method)} {money(num(p.amount) || 0)}
                </p>
              ) : (
                <>
                  <Select value={p.method} onValueChange={(v) => patchPayment(p.key, { method: v })}>
                    <SelectTrigger className="min-w-0 flex-1" aria-label="Payment method">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {methods.map((m) => (
                        <SelectItem key={m} value={m}>{methodLabel(m)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input type="number" min="0" step="0.01" aria-label="Payment amount" className="w-32"
                    value={p.amount} onChange={(e) => patchPayment(p.key, { amount: e.target.value })} />
                </>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={p.removed ? "Put payment back" : "Remove payment"}
                className={cn("shrink-0", !p.removed && "text-destructive")}
                onClick={() =>
                  p.id
                    ? patchPayment(p.key, { removed: !p.removed })
                    : setPayments((prev) => prev.filter((x) => x.key !== p.key))
                }
              >
                {p.removed ? <Undo2 className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
              </Button>
            </div>
          ))}
        </section>

        <Separator />

        {/* Result */}
        <section className="space-y-1 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Total was</span>
            <span>{money(Number(order.total_amount))}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>New total</span>
            <span>{lineProblem ? "Check the items" : money(newTotal)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Payments</span>
            <span>{money(paid)}</span>
          </div>
        </section>

        {!lineProblem && (short || over) && (
          <div className="flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning-subtle p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>
                {over
                  ? `Payments are ${money(-difference)} more than the new total. Lower them to match. If the customer overpaid, give that back yourself.`
                  : noCustomerShort
                    ? `Payments are ${money(difference)} short, and there's no customer on this sale to owe it.`
                    : `${money(difference)} will show as owing on this customer's account.`}
              </span>
            </p>
            <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={matchPayments}>
              Match payment to total
            </Button>
          </div>
        )}
        {(lineProblem || paymentProblem) && (
          <p className="text-sm text-destructive">{lineProblem ?? paymentProblem}</p>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="editReason">Why are you changing this sale?</Label>
          <Textarea id="editReason" rows={2} maxLength={300} value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Cashier keyed 20 instead of 2" />
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <Button type="button" onClick={save} disabled={!canSave}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save changes
        </Button>
      </DialogFooter>
    </>
  );
}
