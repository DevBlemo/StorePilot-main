"use client";

import { useState } from "react";
import { Gift, Loader2, Plus, Minus, History } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { useLoyaltyLedger } from "@/hooks/use-loyalty";
import { adjustLoyaltyPointsAction } from "@/lib/loyalty/actions";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import type { LoyaltyEvent } from "@/types/database";

const EVENT_LABELS: Record<LoyaltyEvent, string> = {
  earn: "Earned",
  redeem: "Redeemed",
  reverse: "Reversed",
  adjust: "Adjusted",
};

interface LoyaltyPanelProps {
  customerId: string;
  customerName: string;
  currentBalance: number;
}

export function LoyaltyPanel({
  customerId,
  customerName,
  currentBalance,
}: LoyaltyPanelProps) {
  const { data: ledger, isLoading } = useLoyaltyLedger(customerId);
  const [adjustOpen, setAdjustOpen] = useState(false);

  function formatDate(date: string) {
    return new Date(date).toLocaleString("en-GH", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Gift className="h-4 w-4" /> Loyalty
          </CardTitle>
          <Button size="sm" variant="outline" onClick={() => setAdjustOpen(true)}>
            Adjust
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="rounded-md bg-accent p-3 mb-3">
          <p className="text-xs text-muted-foreground">Current balance</p>
          <p className="text-2xl font-semibold tracking-tight text-brand-text">
            {currentBalance.toLocaleString()} pts
          </p>
        </div>

        <div className="space-y-2 max-h-72 overflow-y-auto">
          {isLoading ? (
            <div className="flex justify-center py-4">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : !ledger || ledger.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-3 flex items-center justify-center gap-1">
              <History className="h-3.5 w-3.5" />
              No loyalty activity yet
            </p>
          ) : (
            ledger.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center gap-3 rounded-md border p-2.5"
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-sm ${
                    entry.points > 0
                      ? "bg-success-subtle text-success"
                      : "bg-danger-subtle text-destructive"
                  }`}
                >
                  {entry.points > 0 ? (
                    <Plus className="h-4 w-4" />
                  ) : (
                    <Minus className="h-4 w-4" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">
                      {entry.points > 0 ? "+" : ""}
                      {entry.points} pts
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {EVENT_LABELS[entry.event]}
                    </Badge>
                  </div>
                  {entry.notes && (
                    <p className="text-xs text-muted-foreground truncate">
                      {entry.notes}
                    </p>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    {formatDate(entry.created_at)}
                    {entry.profiles &&
                      ` · ${entry.profiles.first_name} ${entry.profiles.last_name}`}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>

      <AdjustDialog
        open={adjustOpen}
        onOpenChange={setAdjustOpen}
        customerId={customerId}
        customerName={customerName}
      />
    </Card>
  );
}

function AdjustDialog({
  open,
  onOpenChange,
  customerId,
  customerName,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customerId: string;
  customerName: string;
}) {
  const queryClient = useQueryClient();
  const [delta, setDelta] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const num = parseInt(delta, 10);
    if (!Number.isFinite(num) || num === 0) {
      toast.error("Enter a non-zero whole number");
      return;
    }
    if (!notes.trim()) {
      toast.error("A reason note is required");
      return;
    }
    setPending(true);
    const result = await adjustLoyaltyPointsAction({
      customer_id: customerId,
      delta: num,
      notes: notes.trim(),
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't adjust the points", { description: result.error });
      return;
    }
    toast.success("Points adjusted", {
      description: `${num > 0 ? "+" : ""}${num} pts for ${customerName}`,
    });
    queryClient.invalidateQueries({ queryKey: ["loyalty"] });
    queryClient.invalidateQueries({ queryKey: ["customers"] });
    setDelta("");
    setNotes("");
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust points for {customerName}</DialogTitle>
          <DialogDescription>
            Add or remove loyalty points manually. Logged in the ledger as a
            manager adjustment.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="adjDelta">Delta</Label>
            <Input
              id="adjDelta"
              type="number"
              step="1"
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
              placeholder="100 to add, -100 to remove"
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="adjNotes">Reason</Label>
            <Input
              id="adjNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Goodwill, correction, promotion, etc."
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
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
