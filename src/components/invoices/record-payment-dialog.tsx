"use client";

import { useState } from "react";
import { CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { recordInvoicePaymentAction } from "@/lib/invoices/actions";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import type { Invoice, PaymentMethod } from "@/types/database";

interface RecordPaymentDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  invoice: Invoice;
}

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "mobile_money", label: "Mobile Money" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "store_credit", label: "Store Credit" },
];

export function RecordPaymentDialog({
  open,
  onOpenChange,
  invoice,
}: RecordPaymentDialogProps) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(invoice.balance_amount.toFixed(2));
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [paidAt, setPaidAt] = useState(
    new Date().toISOString().slice(0, 16)
  );
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = parseFloat(amount);
    if (!Number.isFinite(value) || value === 0) {
      toast.error("Enter a non-zero amount (use a negative value for refunds)");
      return;
    }
    setPending(true);
    const result = await recordInvoicePaymentAction({
      invoice_id: invoice.id,
      amount: value,
      method,
      reference: reference.trim() || undefined,
      paid_at: paidAt ? new Date(paidAt).toISOString() : undefined,
      notes: notes.trim() || undefined,
    });
    setPending(false);
    if (!result.ok) {
      toast.error(value < 0 ? "Couldn't record the refund" : "Couldn't record the payment", {
        description: result.error,
      });
      return;
    }
    toast.success(value < 0 ? "Refund recorded" : "Payment recorded", {
      description: `${fmt(Math.abs(value))} on ${invoice.invoice_number}`,
    });
    queryClient.invalidateQueries({ queryKey: ["invoices"] });
    onOpenChange(false);
  }

  const fmt = (n: number) =>
    `${invoice.currency === "GHS" ? "GH₵" : invoice.currency} ${n.toFixed(2)}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5" />
            Record payment
          </DialogTitle>
          <DialogDescription>
            Apply a payment to invoice {invoice.invoice_number}. Use a negative
            amount to record a refund or correction.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-md border bg-muted/30 p-3 text-sm space-y-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total</span>
              <span className="tabular-nums">{fmt(invoice.total_amount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Already paid</span>
              <span className="tabular-nums">{fmt(invoice.paid_amount)}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>Balance due</span>
              <span className="tabular-nums">
                {fmt(invoice.balance_amount)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="payAmount">Amount</Label>
              <Input
                id="payAmount"
                type="number"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                autoFocus
                disabled={pending}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Method</Label>
              <Select
                value={method}
                onValueChange={(v) => setMethod(v as PaymentMethod)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {METHODS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="payRef">Reference (optional)</Label>
            <Input
              id="payRef"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Cheque #, MoMo TX ID, bank ref…"
              disabled={pending}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="payDate">Date received</Label>
              <Input
                id="payDate"
                type="datetime-local"
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
                disabled={pending}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payNotes">Notes</Label>
              <Input
                id="payNotes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional"
                disabled={pending}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Record payment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
