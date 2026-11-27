"use client";

import { Check } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils/cn";
import { formatQty, pluralise, type SaleUnit } from "@/lib/units";

interface UnitPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productName: string;
  units: SaleUnit[];
  /** Base units on hand at this branch, or null when stock isn't tracked. */
  availableBase: number | null;
  onPick: (unit: SaleUnit) => void;
}

/**
 * "Box or packet?" — the one extra decision multi-unit selling adds at the
 * till.
 *
 * Deliberately a full-screen-ish tap target list rather than a dropdown: a
 * cashier on a tablet mid-queue picks with a thumb, and the price and the
 * stock each choice leaves behind both have to be readable without squinting.
 * It only ever opens for products that actually have a pack size configured —
 * for everything else the tile still adds straight to the cart in one tap,
 * exactly as before.
 */
export function UnitPickerDialog({
  open,
  onOpenChange,
  productName,
  units,
  availableBase,
  onPick,
}: UnitPickerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{productName}</DialogTitle>
          <DialogDescription>
            How are you selling this one?
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {units.map((unit) => {
            // How many of THIS unit the shelf can cover. Shown per option so
            // the cashier sees "2 boxes left" and "9 packets left" side by
            // side instead of having to do the division themselves.
            const canSell =
              availableBase === null
                ? null
                : Math.floor(availableBase / unit.factor);
            const outOfStock = canSell !== null && canSell <= 0;

            return (
              <button
                key={unit.code ?? "__base__"}
                type="button"
                onClick={() => onPick(unit)}
                // Never greyed out: past recorded stock is a warning, not a
                // block, because the shelf can hold what the record doesn't.
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-lg border border-border p-4 text-left transition-colors hover:border-primary/50 hover:bg-accent active:scale-[0.99]"
                )}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {unit.name}
                    {!unit.isBase && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {formatQty(unit.factor)} per {unit.name.toLowerCase()}
                      </span>
                    )}
                  </p>
                  {canSell !== null && (
                    <p className={cn("mt-0.5 text-xs", outOfStock ? "font-medium text-warning" : "text-muted-foreground")}>
                      {outOfStock
                        ? "Out of stock on the system. You can still sell it"
                        : `${formatQty(canSell)} ${pluralise(
                            unit.name,
                            canSell
                          ).toLowerCase()} available`}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-bold">
                    GH₵ {unit.price.toFixed(2)}
                  </span>
                  <Check className="h-4 w-4 text-muted-foreground/40" />
                </div>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
