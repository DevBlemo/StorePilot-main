"use client";

import { LOYALTY_ENABLED } from "@/lib/loyalty/status";
import { useState } from "react";
import { Loader2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { cancelOrder } from "@/lib/orders/actions";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";

interface CancelOrderDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  orderId: string;
  orderTotal: number;
  wasCompleted: boolean;
  /** The order's payments, to say what goes back to the customer. */
  payments?: { method: string; amount: number; status: string }[];
}

function methodName(method: string): string {
  if (method === "cash") return "cash";
  if (method === "mobile_money") return "MoMo";
  return method.replace(/_/g, " ");
}

const money = (n: number) => `GH₵ ${n.toFixed(2)}`;

export function CancelOrderDialog({
  open, onOpenChange, orderId, orderTotal, wasCompleted, payments = [],
}: CancelOrderDialogProps) {
  // What the customer paid, by method: that is what goes back to them.
  const paidBy = new Map<string, number>();
  for (const p of payments) {
    if (p.status !== "completed" || p.amount <= 0) continue;
    paidBy.set(p.method, (paidBy.get(p.method) ?? 0) + Number(p.amount));
  }
  const giveBack = [...paidBy.entries()];

  const [isPending, setIsPending] = useState(false);
  // Required: the note the owner reads later to understand the cancellation.
  const [reason, setReason] = useState("");
  const reasonOk = reason.trim().length >= 3;
  const queryClient = useQueryClient();

  async function handleCancel() {
    if (!reasonOk) {
      toast.error("Add a reason for cancelling this sale");
      return;
    }
    setIsPending(true);
    const result = await cancelOrder(orderId, reason.trim());
    setIsPending(false);

    if (!result.ok) {
      toast.error("Couldn't cancel the order", { description: result.error });
      return;
    }

    const back = result.cashBack + result.otherBack;
    toast.success("Order cancelled", {
      description: [
        back > 0 ? `Give the customer back ${money(back)}.` : null,
        result.shiftClosed
          ? "This sale's shift was already closed, so its cash count stays as it was."
          : null,
        wasCompleted ? (LOYALTY_ENABLED ? "Stock restored and loyalty points reversed." : "Stock restored.") : null,
      ]
        .filter(Boolean)
        .join(" "),
    });

    queryClient.invalidateQueries({ queryKey: ["orders"] });
    queryClient.invalidateQueries({ queryKey: ["inventory"] });
    setReason("");
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            Cancel this sale
          </DialogTitle>
          <DialogDescription>
            For mistakes, like a sale entered twice or the wrong item. If the
            customer is returning something they bought, use Refund instead.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-lg bg-muted p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Sale total</span>
              <span className="font-semibold">{money(orderTotal)}</span>
            </div>
            {giveBack.length > 0 && (
              <div className="space-y-1 border-t pt-2">
                {giveBack.map(([method, amount]) => (
                  <div key={method} className="flex justify-between font-medium">
                    <span>Give back in {methodName(method)}</span>
                    <span>{money(amount)}</span>
                  </div>
                ))}
              </div>
            )}
            {wasCompleted && (
              <>
                <p className="text-xs text-muted-foreground pt-2 border-t">
                  This will:
                </p>
                <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
                  <li>Remove the sale from your sales figures</li>
                  {giveBack.length > 0 && (
                    <li>Take its payment out of the cashier&apos;s cash count</li>
                  )}
                  <li>Put the stock back</li>
                  <li>Keep it in the sales list, marked Voided</li>
                  {LOYALTY_ENABLED && <li>Reverse loyalty points (if customer attached)</li>}
                </ul>
              </>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="cancelReason">
            Reason <span className="text-destructive">*</span>
          </Label>
          <Textarea
            id="cancelReason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Sale entered twice by mistake"
            rows={2}
            maxLength={300}
            required
            aria-required="true"
            disabled={isPending}
          />
          <p className="text-xs text-muted-foreground">
            Saved on the sale so you can see later why it was cancelled.
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Keep sale
          </Button>
          <Button variant="destructive" onClick={handleCancel} disabled={isPending || !reasonOk}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Cancel sale
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
