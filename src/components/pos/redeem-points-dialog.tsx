"use client";

import { useState } from "react";
import { Loader2, Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { redeemLoyaltyPointsAction } from "@/lib/loyalty/actions";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";

interface RedeemPointsDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customerId: string;
  customerName: string;
  availablePoints: number;
  /** Called with the GHS discount amount + points redeemed once the server confirms. */
  onRedeemed: (discount: number, pointsRedeemed: number) => void;
}

/**
 * Redeems loyalty points for an in-progress cart. Server is the only authority
 * — it atomically debits points and writes a ledger entry. The caller decides
 * how to apply the resulting cash value as a discount on the cart.
 */
export function RedeemPointsDialog({
  open,
  onOpenChange,
  customerId,
  customerName,
  availablePoints,
  onRedeemed,
}: RedeemPointsDialogProps) {
  const [points, setPoints] = useState("");
  const [pending, setPending] = useState(false);

  const settings = useAuthStore((s) => s.organisation?.settings);
  const earnRate = settings?.loyalty?.earn_points_per_unit ?? 1;
  const redeemRate = settings?.loyalty?.redeem_value_per_point ?? 0.01;
  const minPoints = settings?.loyalty?.min_redeem_points ?? 0;

  const numericPoints = parseInt(points || "0", 10) || 0;
  const cashValue = numericPoints * redeemRate;

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    if (!numericPoints) {
      toast.error("Enter a points amount");
      return;
    }
    if (numericPoints > availablePoints) {
      toast.error("Not enough points available");
      return;
    }
    if (minPoints && numericPoints < minPoints) {
      toast.error(`Minimum ${minPoints} points to redeem`);
      return;
    }
    setPending(true);
    const result = await redeemLoyaltyPointsAction({
      customer_id: customerId,
      points: numericPoints,
      amount: cashValue,
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't redeem points", { description: result.error });
      return;
    }
    onRedeemed(cashValue, numericPoints);
    toast.success("Points redeemed", {
      description: `${numericPoints.toLocaleString()} pts applied as a GH₵ ${cashValue.toFixed(2)} discount.`,
    });
    setPoints("");
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Gift className="h-5 w-5" />
            Redeem loyalty points
          </DialogTitle>
          <DialogDescription>
            Apply {customerName}&apos;s loyalty points as a discount.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleRedeem} className="space-y-4">
          <div className="rounded-md border bg-muted p-3 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Available balance</span>
              <span className="font-semibold">
                {availablePoints.toLocaleString()} pts
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Earn rate</span>
              <span>{earnRate} pt per GH₵ spent</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Redeem rate</span>
              <span>1 pt = GH₵ {redeemRate.toFixed(4)}</span>
            </div>
            {!!minPoints && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Minimum redeem</span>
                <span>{minPoints} pts</span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="redeemPoints">Points to redeem</Label>
            <Input
              id="redeemPoints"
              type="number"
              min="0"
              step="1"
              max={availablePoints}
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              placeholder="0"
              autoFocus
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">
              Discount value:{" "}
              <span className="font-semibold text-foreground">
                GH₵ {cashValue.toFixed(2)}
              </span>
            </p>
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
              Redeem
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
