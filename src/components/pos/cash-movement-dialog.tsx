"use client";

import { useState } from "react";
import { Loader2, ArrowDownCircle, ArrowUpCircle, Briefcase } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { recordCashMovementAction } from "@/lib/shifts/actions";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import type { CashMovementType } from "@/types/database";

interface CashMovementDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  shiftId: string;
  /** Restrict the type picker (e.g. only allow drops). */
  allowedTypes?: CashMovementType[];
}

const TYPE_META: Record<
  CashMovementType,
  { label: string; description: string; icon: typeof ArrowDownCircle }
> = {
  pay_in: {
    label: "Cash in",
    description: "Add cash to the drawer (additional float, change top-up).",
    icon: ArrowUpCircle,
  },
  pay_out: {
    label: "Cash out",
    description: "Remove cash for a non-sale purpose (supplier paid in cash).",
    icon: ArrowDownCircle,
  },
  drop: {
    label: "Drop / Bank deposit",
    description: "Move cash to the safe or bank. Leaves the drawer permanently.",
    icon: Briefcase,
  },
  refund: {
    label: "Manual cash refund",
    description: "Record a cash refund unrelated to an order.",
    icon: ArrowDownCircle,
  },
};

export function CashMovementDialog({
  open,
  onOpenChange,
  shiftId,
  allowedTypes,
}: CashMovementDialogProps) {
  const types = allowedTypes ?? (["pay_in", "pay_out", "drop"] as const);
  const [type, setType] = useState<CashMovementType>(types[0]);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const queryClient = useQueryClient();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = parseFloat(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter an amount greater than 0");
      return;
    }
    if (!reason.trim()) {
      toast.error("Reason is required");
      return;
    }
    setPending(true);
    const result = await recordCashMovementAction({
      shift_id: shiftId,
      type,
      amount: value,
      reason: reason.trim(),
      notes: notes.trim() || undefined,
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't record the cash movement", {
        description: result.error,
      });
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["cash_movements"] });
    queryClient.invalidateQueries({ queryKey: ["shifts"] });
    setAmount("");
    setReason("");
    setNotes("");
    toast.success("Cash movement recorded", {
      description: `${TYPE_META[type].label}: GH₵ ${value.toFixed(2)}`,
    });
    onOpenChange(false);
  }

  const meta = TYPE_META[type];
  const Icon = meta.icon;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon className="h-5 w-5" />
            Record cash movement
          </DialogTitle>
          <DialogDescription>{meta.description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Type</Label>
            <Select
              value={type}
              onValueChange={(v) => setType(v as CashMovementType)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {types.map((t) => (
                  <SelectItem key={t} value={t}>
                    {TYPE_META[t].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cmAmount">Amount (GH₵)</Label>
            <Input
              id="cmAmount"
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              autoFocus
              disabled={pending}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cmReason">Reason</Label>
            <Input
              id="cmReason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Supplier delivery paid in cash"
              disabled={pending}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cmNotes">Notes (optional)</Label>
            <Input
              id="cmNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Receipt #, supplier name, etc."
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
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Record
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
