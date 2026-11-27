"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Loader2, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProducts } from "@/hooks/use-products";
import { useOrder } from "@/hooks/use-orders";
import { useBranchProductUnits } from "@/hooks/use-product-units";
import { ProductPicker } from "@/components/products/product-picker";
import {
  buildSaleUnits,
  findUnit,
  sellableUnits,
  pluralise,
  type SaleUnit,
} from "@/lib/units";
import { useAuthStore } from "@/stores/auth-store";
import { recordManualSaleAction } from "@/lib/sales/actions";
import { ImportSalesDialog } from "@/components/sales/import-sales-dialog";
import { SendReceiptDialog } from "@/components/receipts/send-receipt-dialog";
import { receiptFromOrder } from "@/lib/receipts/from-order";
import { toast } from "@/lib/toast";
import type { PaymentMethod } from "@/types/database";

/**
 * Record a sale by hand.
 *
 * Every figure here is a preview only — the server re-prices the whole sale
 * from the catalogue before it writes anything, so what this form computes
 * is for the user's benefit, not the ledger's.
 */

const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "mobile_money", label: "Mobile money" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "store_credit", label: "Store credit" },
];

type Line = {
  key: string;
  product_id: string;
  quantity: string;
  unit_price: string;
  discount_amount: string;
  /** Pack this line is entered in. null = the product's base unit. */
  unit_code: string | null;
};

const emptyLine = (): Line => ({
  key: crypto.randomUUID(),
  product_id: "",
  quantity: "1",
  unit_price: "",
  discount_amount: "",
  unit_code: null,
});

/** datetime-local wants "YYYY-MM-DDTHH:mm" in local time, not an ISO string. */
function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function ManualSaleForm() {
  const router = useRouter();
  const branch = useAuthStore((s) => s.currentBranch);
  const { data: products } = useProducts();
  const { data: productUnits } = useBranchProductUnits();

  const [importOpen, setImportOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [occurredAt, setOccurredAt] = useState(() =>
    toLocalInputValue(new Date())
  );
  const [notes, setNotes] = useState("");
  const [pending, startTransition] = useTransition();

  // The order just recorded, re-read from the server so its receipt is built
  // from the stored row rather than from form state that has since been reset.
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const { data: lastOrder } = useOrder(lastOrderId ?? "");
  const orgName = useAuthStore((s) => s.organisation?.name ?? "StorePilot");
  const orgSettings = useAuthStore((s) => s.organisation?.settings);

  const productById = useMemo(
    () => new Map((products ?? []).map((p) => [p.id, p])),
    [products]
  );

  /** Units a line can be entered in. Just the base unit for most products. */
  const unitsFor = (productId: string): SaleUnit[] => {
    const product = productById.get(productId);
    if (!product) return [];
    return sellableUnits(buildSaleUnits(product, productUnits?.get(productId)));
  };

  // Backdating window mirrors MAX_BACKDATE_DAYS in the action. The input's
  // own min/max keeps the picker honest; the server still re-checks.
  const bounds = useMemo(() => {
    const now = new Date();
    const min = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    return { min: toLocalInputValue(min), max: toLocalInputValue(now) };
  }, []);

  const updateLine = (key: string, patch: Partial<Line>) =>
    setLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, ...patch } : l))
    );

  const preview = useMemo(() => {
    let subtotal = 0;
    let discount = 0;
    let tax = 0;
    for (const line of lines) {
      const product = productById.get(line.product_id);
      if (!product) continue;
      const qty = Number(line.quantity) || 0;
      // Price the preview per SOLD unit so the running total matches what the
      // server will compute for the same line.
      const unit =
        findUnit(
          buildSaleUnits(product, productUnits?.get(product.id)),
          line.unit_code
        ) ?? null;
      const price =
        line.unit_price === ""
          ? unit?.price ?? Number(product.base_price)
          : Number(line.unit_price);
      const gross = (Number.isFinite(price) ? price : 0) * qty;
      const off = Math.min(Number(line.discount_amount) || 0, gross);
      subtotal += gross;
      discount += off;
      tax += (gross - off) * Number(product.tax_rate ?? 0);
    }
    return { subtotal, discount, tax, total: subtotal - discount + tax };
  }, [lines, productById, productUnits]);

  const money = (n: number) => `GH₵ ${n.toFixed(2)}`;

  const onSubmit = () => {
    const filled = lines.filter((l) => l.product_id);
    if (filled.length === 0) {
      toast.error("Add at least one item to the sale.");
      return;
    }
    if (!branch?.id) {
      toast.error("No branch selected.");
      return;
    }

    startTransition(async () => {
      const res = await recordManualSaleAction({
        branch_id: branch.id,
        payment_method: paymentMethod,
        // Local wall-clock from the picker → absolute instant for the server.
        occurred_at: new Date(occurredAt).toISOString(),
        notes: notes.trim() || undefined,
        lines: filled.map((l) => ({
          product_id: l.product_id,
          quantity: Number(l.quantity) || 0,
          unit_code: l.unit_code,
          unit_price: l.unit_price === "" ? undefined : Number(l.unit_price),
          discount_amount:
            l.discount_amount === "" ? undefined : Number(l.discount_amount),
        })),
      });

      if (!res.ok) {
        toast.error("Couldn't record the sale", { description: res.error });
        return;
      }

      if (res.corrections > 0) {
        // Still a success, but the stock adjustment is worth a second look.
        toast.warning("Sale recorded", {
          description: `${res.corrections} item${
            res.corrections === 1 ? "" : "s"
          } had less stock on record than was sold — the difference was booked in and logged.`,
        });
      } else {
        toast.success("Sale recorded");
      }
      setLastOrderId(res.order_id);
      setLines([emptyLine()]);
      setNotes("");
      router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-foreground">Record a sale</h1>
          <p className="text-sm text-muted-foreground">
            Enter a sale that happened away from the till. It lands in reports,
            revenue, and stock exactly like one rung up on the terminal.
          </p>
        </div>

        {/* Bulk alternative to this form: for a business arriving with a
            spreadsheet of history, typing it back in one sale at a time is
            not a realistic migration. */}
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          onClick={() => setImportOpen(true)}
        >
          <FileSpreadsheet className="mr-2 h-4 w-4" />
          Import from Excel
        </Button>
      </div>

      <ImportSalesDialog open={importOpen} onOpenChange={setImportOpen} />

      {lastOrder && (
        <SendReceiptDialog
          open={sendOpen}
          onOpenChange={setSendOpen}
          payload={receiptFromOrder(lastOrder, {
            businessName: orgName,
            branchName: branch?.name ?? null,
            header: orgSettings?.receipt_header,
            footer: orgSettings?.receipt_footer,
          })}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Items</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {lines.map((line) => {
            const product = productById.get(line.product_id);
            const lineUnits = unitsFor(line.product_id);
            const lineUnit = findUnit(lineUnits, line.unit_code);
            return (
              <div
                key={line.key}
                className="grid grid-cols-2 gap-3 rounded-md border border-border p-3 sm:grid-cols-12"
              >
                <div className="col-span-2 space-y-1.5 sm:col-span-5">
                  <Label htmlFor={`product-${line.key}`}>Product</Label>
                  <ProductPicker
                    id={`product-${line.key}`}
                    products={products ?? []}
                    value={line.product_id}
                    onChange={(v) =>
                      // Reset the pack: it belonged to the previous product.
                      updateLine(line.key, { product_id: v, unit_code: null })
                    }
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Qty</Label>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={line.quantity}
                    onChange={(e) =>
                      updateLine(line.key, { quantity: e.target.value })
                    }
                  />
                  {/* Only for products with a pack size. Clearing the manual
                      price lets the pack's own price take over — otherwise a
                      price typed against packets would stick to a box. */}
                  {lineUnits.length > 1 && (
                    <Select
                      value={line.unit_code ?? "__base__"}
                      onValueChange={(v) =>
                        updateLine(line.key, {
                          unit_code: v === "__base__" ? null : v,
                          unit_price: "",
                        })
                      }
                    >
                      <SelectTrigger className="h-10 text-xs sm:h-8">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {lineUnits.map((u) => (
                          <SelectItem
                            key={u.code ?? "__base__"}
                            value={u.code ?? "__base__"}
                          >
                            {pluralise(u.name, 2)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Unit price</Label>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    placeholder={
                      lineUnit
                        ? lineUnit.price.toFixed(2)
                        : product
                          ? Number(product.base_price).toFixed(2)
                          : "0.00"
                    }
                    value={line.unit_price}
                    onChange={(e) =>
                      updateLine(line.key, { unit_price: e.target.value })
                    }
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Discount</Label>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0.00"
                    value={line.discount_amount}
                    onChange={(e) =>
                      updateLine(line.key, { discount_amount: e.target.value })
                    }
                  />
                </div>

                <div className="flex items-end justify-end sm:col-span-1 sm:justify-start">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove line"
                    disabled={lines.length === 1}
                    onClick={() =>
                      setLines((prev) => prev.filter((l) => l.key !== line.key))
                    }
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            );
          })}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setLines((prev) => [...prev, emptyLine()])}
          >
            <Plus className="mr-2 h-4 w-4" />
            Add item
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Details</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Payment method</Label>
            <Select
              value={paymentMethod}
              onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="occurredAt">When it happened</Label>
            <Input
              id="occurredAt"
              type="datetime-local"
              value={occurredAt}
              min={bounds.min}
              max={bounds.max}
              onChange={(e) => setOccurredAt(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Can be backdated up to 90 days.
            </p>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="notes">Notes (optional)</Label>
            <Textarea
              id="notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything worth remembering about this sale"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4 sm:p-6">
          <dl className="space-y-1 text-sm">
            <Row label="Subtotal" value={money(preview.subtotal)} />
            {preview.discount > 0 && (
              <Row label="Discount" value={`− ${money(preview.discount)}`} />
            )}
            <Row label="Tax" value={money(preview.tax)} />
            <div className="flex items-center justify-between border-t pt-2 text-base font-semibold">
              <span>Total</span>
              <span>{money(preview.total)}</span>
            </div>
          </dl>

          {/* The sale just recorded is still the one on screen, so offering
              to send its receipt here saves a trip to the transaction list
              and back. Waits for the order to load — the payload is built
              from the stored row, so a receipt sent from here is identical
              to one sent from the transaction itself. */}
          {lastOrder && (
            <Button
              variant="outline"
              className="w-full"
              onClick={() => setSendOpen(true)}
            >
              <Send className="mr-2 h-4 w-4" />
              Send receipt to customer
            </Button>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" asChild>
              <Link href="/orders">Back to transactions</Link>
            </Button>
            <Button onClick={onSubmit} disabled={pending || preview.total <= 0}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Record sale
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-muted-foreground">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
