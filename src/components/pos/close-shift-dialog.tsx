"use client";

import { useState, useEffect } from "react";
import { Loader2, ClipboardCheck, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  closeShiftWithCountAction,
  getShiftSummaryAction,
} from "@/lib/shifts/actions";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import type { ShiftSummary } from "@/types/database";

interface CloseShiftDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  shiftId: string;
  onClosed?: () => void;
}

export function CloseShiftDialog(props: CloseShiftDialogProps) {
  // Remount the body on each open so the form state starts fresh — avoids
  // a setState-in-effect pattern just to reset on open.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open && <CloseShiftDialogBody {...props} />}
    </Dialog>
  );
}

/**
 * End-of-shift count dialog. Shows the system-expected cash drawer balance
 * derived from sales/refunds/movements, asks the cashier to count the till,
 * and reports the variance after closing.
 */
function CloseShiftDialogBody({
  onOpenChange,
  shiftId,
  onClosed,
}: CloseShiftDialogProps) {
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [counted, setCounted] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [closedSummary, setClosedSummary] = useState<
    | (ShiftSummary & { sales_cash: number; refund_cash: number })
    | null
  >(null);
  const queryClient = useQueryClient();

  // One-time fetch on mount. The wrapper guarantees we mount only when the
  // dialog opens, so this runs exactly when needed.
  useEffect(() => {
    let cancelled = false;
    void getShiftSummaryAction(shiftId).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        toast.error("Couldn't load the shift summary", {
          description: result.error,
        });
      }
      else setSummary(result.summary);
    });
    return () => {
      cancelled = true;
    };
  }, [shiftId]);

  async function handleClose(e: React.FormEvent) {
    e.preventDefault();
    const value = parseFloat(counted);
    if (!Number.isFinite(value) || value < 0) {
      toast.error("Counted cash must be 0 or greater");
      return;
    }
    setPending(true);
    const result = await closeShiftWithCountAction({
      shift_id: shiftId,
      counted_cash: value,
      notes: notes.trim() || null,
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't close the shift", { description: result.error });
      return;
    }
    setClosedSummary(result.summary);
    toast.success("Shift closed");
    queryClient.invalidateQueries({ queryKey: ["shifts"] });
    queryClient.invalidateQueries({ queryKey: ["cash_movements"] });
    onClosed?.();
  }

  function moneyRow(label: string, value: number, tone?: "muted" | "warn") {
    return (
      <div className="flex justify-between text-sm">
        <span className={tone === "muted" ? "text-muted-foreground" : ""}>
          {label}
        </span>
        <span
          className={
            tone === "warn" ? "text-destructive font-semibold" : ""
          }
        >
          GH₵ {value.toFixed(2)}
        </span>
      </div>
    );
  }

  // After-close summary view
  if (closedSummary) {
    const variance = closedSummary.variance ?? 0;
    return (
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-success" />
            Shift closed
          </DialogTitle>
          <DialogDescription>
            Drawer count is recorded. Variance is logged for the shift report.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {moneyRow("Opening cash", closedSummary.opening_cash, "muted")}
          {moneyRow("Cash sales", closedSummary.sales_cash, "muted")}
          {moneyRow("Cash refunds", -closedSummary.refund_cash, "muted")}
          {moneyRow("Pay-in", closedSummary.pay_in, "muted")}
          {moneyRow("Pay-out", -closedSummary.pay_out, "muted")}
          {moneyRow("Drops", -closedSummary.drops, "muted")}
          <Separator />
          {moneyRow("Expected", closedSummary.expected_cash)}
          {moneyRow("Counted", closedSummary.closing_cash ?? 0)}
          <div className="flex justify-between text-base font-semibold">
            <span>Variance</span>
            <span
              className={
                Math.abs(variance) < 0.005
                  ? "text-success"
                  : variance > 0
                    ? "text-warning"
                    : "text-destructive"
              }
            >
              {variance >= 0 ? "+" : ""}GH₵ {variance.toFixed(2)}
            </span>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    );
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5" />
          Close shift
        </DialogTitle>
        <DialogDescription>
          Count the cash drawer and confirm the closing total.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleClose} className="space-y-4">
        {!summary ? (
          <div className="flex justify-center py-4">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-2 rounded-lg border bg-muted p-3 text-sm">
            {moneyRow("Opening cash", summary.opening_cash, "muted")}
            {moneyRow("Cash sales", summary.sales_cash, "muted")}
            {moneyRow("Cash refunds", -summary.refund_cash, "muted")}
            {moneyRow("Pay-in", summary.pay_in, "muted")}
            {moneyRow("Pay-out", -summary.pay_out, "muted")}
            {moneyRow("Drops", -summary.drops, "muted")}
            <Separator />
            <div className="flex justify-between font-semibold">
              <span>Expected in drawer</span>
              <span>GH₵ {summary.expected_cash.toFixed(2)}</span>
            </div>
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground pt-1">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              Count the till; differences will be logged as variance.
            </p>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="countedCash">Counted cash (GH₵)</Label>
          <Input
            id="countedCash"
            type="number"
            step="0.01"
            min="0"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
            placeholder="0.00"
            autoFocus
            disabled={pending}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="closeNotes">Notes (optional)</Label>
          <Input
            id="closeNotes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Anything noteworthy about this shift"
            disabled={pending}
          />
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
          <Button type="submit" disabled={pending || !summary}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Close shift
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
