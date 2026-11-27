"use client";

import { useState } from "react";
import { Loader2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { openShiftWithFloatAction } from "@/lib/shifts/actions";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";

interface OpenShiftDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  cashierId: string;
  branchId: string | null;
  onOpened?: (shiftId: string) => void;
}

/**
 * Prompts the cashier for an opening cash float at the start of their shift.
 * Used both from the POS terminal (after PIN unlock) and back-office "Force
 * open shift" admin tools.
 */
export function OpenShiftDialog({
  open,
  onOpenChange,
  cashierId,
  branchId,
  onOpened,
}: OpenShiftDialogProps) {
  const [openingCash, setOpeningCash] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const queryClient = useQueryClient();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amount = parseFloat(openingCash || "0");
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error("Opening float must be 0 or greater");
      return;
    }
    setPending(true);
    const result = await openShiftWithFloatAction({
      cashier_id: cashierId,
      opening_cash: amount,
      branch_id: branchId,
      notes: notes.trim() || null,
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't open the shift", { description: result.error });
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["shifts"] });
    if (result.shift_id) onOpened?.(result.shift_id);
    toast.success("Shift opened", {
      description: `Opening float GH₵ ${amount.toFixed(2)}.`,
    });
    onOpenChange(false);
    setOpeningCash("");
    setNotes("");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wallet className="h-5 w-5" />
            Start your shift
          </DialogTitle>
          <DialogDescription>
            Count the cash currently in the drawer and record it as your opening float.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="openingCash">Opening cash (GH₵)</Label>
            <Input
              id="openingCash"
              type="number"
              step="0.01"
              min="0"
              autoFocus
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              placeholder="0.00"
              disabled={pending}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="openingNotes">Notes (optional)</Label>
            <Input
              id="openingNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Float topped up from safe"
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
              Skip
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Open shift
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
