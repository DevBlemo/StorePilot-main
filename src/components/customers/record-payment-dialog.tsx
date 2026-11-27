"use client";

import { useState } from "react";
import { Loader2, Banknote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { useRecordCustomerPayment } from "@/hooks/use-customers";
import { toast } from "@/lib/toast";

interface RecordPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
  outstandingBalance: number;
}

export function RecordPaymentDialog({
  open, onOpenChange, customerId, customerName, outstandingBalance,
}: RecordPaymentDialogProps) {
  const recordPayment = useRecordCustomerPayment();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "mobile_money">("cash");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = parseFloat(amount);
    if (isNaN(value) || value <= 0) { toast.error("Enter a valid amount"); return; }
    if (value > outstandingBalance) { toast.error(`Amount exceeds outstanding balance of GH₵ ${outstandingBalance.toFixed(2)}`); return; }

    try {
      await recordPayment.mutateAsync({ id: customerId, amount: value, method });
      toast.success("Payment recorded", {
        description: `GH₵ ${value.toFixed(2)} from ${customerName}`,
      });
      setAmount("");
      onOpenChange(false);
    } catch (err) {
      toast.error("Couldn't record the payment", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Record Payment</DialogTitle>
          <DialogDescription>
            Record a payment from {customerName}. It pays off their unpaid sales first, oldest first.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-lg bg-muted p-4 text-center">
            <p className="text-xs text-muted-foreground">Outstanding Balance</p>
            <p className="text-2xl font-bold text-destructive">GH₵ {outstandingBalance.toFixed(2)}</p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(["cash", "mobile_money"] as const).map((m) => (
              <Button
                key={m}
                type="button"
                variant={method === m ? "default" : "outline"}
                onClick={() => setMethod(m)}
              >
                {m === "cash" ? "Cash" : "Mobile money"}
              </Button>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label>Payment Amount (GHS)</Label>
            <div className="relative">
              <Banknote className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="number" step="0.01" min="0.01" max={outstandingBalance}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="pl-10 h-12 text-lg"
                autoFocus
              />
            </div>
          </div>

          {amount && parseFloat(amount) > 0 && parseFloat(amount) <= outstandingBalance && (
            <div className="text-center text-sm text-muted-foreground">
              Remaining after payment: <span className="font-semibold">GH₵ {(outstandingBalance - parseFloat(amount)).toFixed(2)}</span>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={recordPayment.isPending}>
              {recordPayment.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Record Payment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
