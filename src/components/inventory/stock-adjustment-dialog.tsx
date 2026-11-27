"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, Minus, Plus } from "lucide-react";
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
import { useCountedSince, useCreateStockAdjustment, useInventory } from "@/hooks/use-inventory";
import { useProducts } from "@/hooks/use-products";
import { useBranchProductUnits } from "@/hooks/use-product-units";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/toast";
import {
  buildSaleUnits,
  findUnit,
  formatStockFull,
  pluralise,
  toBaseQuantity,
  type SaleUnit,
} from "@/lib/units";
import type { AdjustmentReason } from "@/types/database";
import { entryMistakeNotes, LOSS_REASONS } from "@/lib/inventory/stock-loss";
import { backdateRange, MAX_BACKDATE_DAYS, occurredAtFor } from "@/lib/inventory/backdate";

type Direction = "add" | "remove";

// The reason decides the audit trail and whether profit counts it as a loss;
// the direction decides the sign. A counted shortfall and a typing mistake
// are separate choices on purpose: "fixing a counting mistake" used to cover
// both, and every typo corrected that way showed up as lost stock in profit.
type ReasonChoice = AdjustmentReason | "entry_mistake";

const REASONS: Record<Direction, { value: ReasonChoice; label: string }[]> = {
  add: [
    { value: "received", label: "New stock arrived" },
    { value: "return", label: "Customer brought something back" },
    { value: "transfer_in", label: "Came from another branch" },
    { value: "count_correction", label: "Counted, and there's more than recorded" },
    { value: "entry_mistake", label: "I entered too little by mistake" },
    { value: "other", label: "Other" },
  ],
  remove: [
    { value: "damage", label: "Damaged or expired" },
    { value: "theft", label: "Missing or stolen" },
    { value: "count_correction", label: "Counted, and there's less than recorded" },
    { value: "entry_mistake", label: "I entered too much by mistake" },
    { value: "transfer_out", label: "Sent to another branch" },
    { value: "other", label: "Other" },
  ],
};

interface StockAdjustmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselectedProductId?: string;
}

export function StockAdjustmentDialog({
  open,
  onOpenChange,
  preselectedProductId,
}: StockAdjustmentDialogProps) {
  const { data: products } = useProducts();
  const { data: inventory } = useInventory();
  const { data: productUnits } = useBranchProductUnits();
  const adjustment = useCreateStockAdjustment();

  const [productId, setProductId] = useState(preselectedProductId ?? "");
  const [direction, setDirection] = useState<Direction>("add");
  const [quantity, setQuantity] = useState("");
  const [unitCode, setUnitCode] = useState<string | null>(null);

  // The dialog stays mounted, so useState above only sees the first
  // preselection. Each time it opens for a product (⋮ → Stock Adjustment),
  // select that product, adjusting state during render rather than in an
  // effect so the form never flashes "Select product" first.
  const [syncedFor, setSyncedFor] = useState<string | null>(
    open ? preselectedProductId ?? null : null
  );
  const openFor = open ? preselectedProductId ?? null : null;
  if (openFor !== syncedFor) {
    setSyncedFor(openFor);
    if (openFor && openFor !== productId) {
      setProductId(openFor);
      setUnitCode(null);
    }
  }
  const [reason, setReason] = useState<ReasonChoice>("received");
  const countsAsLoss = direction === "remove" && reason !== "entry_mistake" && LOSS_REASONS.has(reason as AdjustmentReason);
  const [notes, setNotes] = useState("");
  // null = today. Kept as "not chosen" rather than today's date so a form
  // left open overnight still means the day it is saved.
  const [day, setDay] = useState<string | null>(null);
  const range = backdateRange();
  const pickedDay = day && day !== range.max ? day : null;
  const pickedLabel = pickedDay
    ? new Date(`${pickedDay}T12:00:00`).toLocaleDateString("en-GH", {
        weekday: "short", day: "numeric", month: "short",
      })
    : null;
  // Counted on or after the chosen day? Then the count may already include
  // what is being recorded now.
  const { data: countedOn } = useCountedSince(
    pickedDay ? productId || null : null,
    pickedDay ? new Date(`${pickedDay}T00:00:00`).toISOString() : null
  );

  const product = products?.find((p) => p.id === productId) ?? null;
  const units: SaleUnit[] = product
    ? buildSaleUnits(product, productUnits?.get(product.id))
    : [];
  // A pack the user picked stops existing the moment they switch products, so
  // resolve through findUnit and fall back to the base rather than carrying a
  // stale factor across the change.
  const activeUnit = findUnit(units, unitCode) ?? units[0];
  const factor = activeUnit?.factor ?? 1;

  // Everything below is in BASE units — the same unit the inventory row is
  // stored in. The figure in the box is whatever pack the user chose.
  const currentQty = productId
    ? Number(
        inventory?.find(
          (i) => i.product_id === productId && i.variant_id == null
        )?.quantity ?? 0
      )
    : null;
  const qtyNum = parseFloat(quantity);
  const validQty = Number.isFinite(qtyNum) && qtyNum > 0;
  const baseChange = validQty ? toBaseQuantity(qtyNum, factor) : 0;
  const newQty =
    currentQty !== null && validQty
      ? direction === "remove"
        ? currentQty - baseChange
        : currentQty + baseChange
      : null;

  function switchDirection(d: Direction) {
    setDirection(d);
    setReason(d === "add" ? "received" : "damage");
  }

  function switchProduct(id: string) {
    setProductId(id);
    setUnitCode(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!productId) {
      toast.error("Select a product");
      return;
    }
    if (!validQty) {
      toast.error("Enter a valid quantity");
      return;
    }

    let occurredAt: string | undefined;
    try {
      occurredAt = day ? occurredAtFor(day) : undefined;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Pick a valid date");
      return;
    }

    try {
      await adjustment.mutateAsync({
        product_id: productId,
        quantity_change: direction === "remove" ? -baseChange : baseChange,
        // An entry mistake is "other" with a marked note: corrected stock,
        // never a loss (lib/inventory/stock-loss.ts).
        reason: reason === "entry_mistake" ? "other" : reason,
        notes: reason === "entry_mistake" ? entryMistakeNotes(notes) : notes.trim() || undefined,
        unit_code: activeUnit?.code ?? null,
        unit_name: activeUnit && !activeUnit.isBase ? activeUnit.name : null,
        unit_factor: factor,
        occurred_at: occurredAt,
      });
      toast.success("Stock adjusted", { description: product?.name });
      // Reset and close
      setProductId("");
      setDirection("add");
      setQuantity("");
      setUnitCode(null);
      setReason("received");
      setNotes("");
      setDay(null);
      onOpenChange(false);
    } catch (err) {
      toast.error("Couldn't adjust the stock", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust Stock</DialogTitle>
          <DialogDescription>
            Add or remove stock and say why — every change is kept in the
            history.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={direction === "add" ? "default" : "outline"}
              onClick={() => switchDirection("add")}
            >
              <Plus className="mr-2 h-4 w-4" /> Add stock
            </Button>
            <Button
              type="button"
              variant={direction === "remove" ? "destructive" : "outline"}
              onClick={() => switchDirection("remove")}
            >
              <Minus className="mr-2 h-4 w-4" /> Remove stock
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label>Product</Label>
            <Select value={productId} onValueChange={switchProduct}>
              <SelectTrigger>
                <SelectValue placeholder="Select product" />
              </SelectTrigger>
              <SelectContent>
                {products?.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>What happened?</Label>
            <Select
              value={reason}
              onValueChange={(v) => setReason(v as ReasonChoice)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REASONS[direction].map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {direction === "remove" && (
              <p className={`text-xs ${countsAsLoss ? "text-warning" : "text-muted-foreground"}`}>
                {countsAsLoss
                  ? "Counts as a stock loss in your profit, at cost price."
                  : reason === "entry_mistake"
                    ? "Only corrects the stock figure. Not counted as a loss."
                    : "Not counted as a loss."}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adjDate">When did this happen?</Label>
            <Input
              id="adjDate"
              type="date"
              min={range.min}
              max={range.max}
              value={day ?? range.max}
              onChange={(e) => setDay(e.target.value || null)}
            />
            <p className="text-xs text-muted-foreground">
              {pickedLabel
                ? `Reports will show this on ${pickedLabel}. The history also shows it was entered today.`
                : `Forgot to record something? Pick the day it happened, up to ${MAX_BACKDATE_DAYS} days back.`}
            </p>
            {countedOn && product && (
              <p className="flex gap-1.5 rounded-md border border-warning/40 bg-warning-subtle px-2.5 py-2 text-xs">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                <span>
                  {product.name} was counted on{" "}
                  {new Date(countedOn).toLocaleDateString("en-GH", { day: "numeric", month: "short" })}
                  . If that count already included this stock, saving it
                  now will count it twice.
                </span>
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adjQty">
              How many to {direction === "add" ? "add" : "remove"}?
            </Label>
            <div className="flex gap-2">
              <Input
                id="adjQty"
                type="number"
                step="1"
                min="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="0"
                required
                className="flex-1"
              />
              {/* Only rendered when the product actually has a pack size.
                  Goods arrive by the carton — making someone multiply by 4
                  in their head before typing is how counts drift. */}
              {units.length > 1 && (
                <Select
                  value={unitCode ?? "__base__"}
                  onValueChange={(v) =>
                    setUnitCode(v === "__base__" ? null : v)
                  }
                >
                  <SelectTrigger className="w-28 shrink-0 sm:w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {units.map((u) => (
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

            {/* What the pack works out to. Shown before the stock preview so
                the conversion is never something the user has to infer from a
                number that changed by more than they typed. */}
            {factor > 1 && validQty && product && (
              <p className="text-xs text-muted-foreground">
                That&apos;s {baseChange}{" "}
                {pluralise(units[0].name, baseChange).toLowerCase()}.
              </p>
            )}

            {newQty !== null && product && (
              <p
                className={cn(
                  "text-xs",
                  newQty < 0 ? "text-destructive" : "text-muted-foreground"
                )}
              >
                {newQty < 0
                  ? `You only have ${formatStockFull(
                      currentQty ?? 0,
                      product,
                      productUnits?.get(product.id)
                    )} in stock — you can't remove that much.`
                  : `Stock goes from ${formatStockFull(
                      currentQty ?? 0,
                      product,
                      productUnits?.get(product.id)
                    )} to ${formatStockFull(
                      newQty,
                      product,
                      productUnits?.get(product.id)
                    )}.`}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adjNotes">Notes (optional)</Label>
            <Input
              id="adjNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything worth remembering, e.g. supplier name"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={adjustment.isPending || (newQty !== null && newQty < 0)}
            >
              {adjustment.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              {direction === "add" ? "Add to stock" : "Remove from stock"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
