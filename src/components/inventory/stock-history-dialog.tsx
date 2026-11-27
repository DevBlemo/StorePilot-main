"use client";

import { ArrowDown, ArrowUp, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useStockHistory } from "@/hooks/use-inventory";
import { formatQtyWithUnit } from "@/lib/units";
import { recordedLaterOn } from "@/lib/inventory/backdate";
import type { StockAdjustment } from "@/types/database";

/**
 * How the movement was entered, when that differs from the stored figure.
 * Returns null for base-unit movements — every row written before pack sizes
 * existed, and every row in a shop that doesn't use them — where restating
 * the same number in brackets would be pure noise.
 */
function movementInPacks(m: Pick<StockAdjustment, "quantity_change" | "unit_name" | "unit_factor">): string | null {
  const factor = Number(m.unit_factor ?? 1);
  if (!m.unit_name || factor <= 1) return null;
  return formatQtyWithUnit(
    Math.abs(Number(m.quantity_change)) / factor,
    m.unit_name,
    m.unit_name
  );
}

const reasonLabels: Record<string, string> = {
  received: "Stock Received",
  damage: "Damage",
  theft: "Theft",
  count_correction: "Count Correction",
  return: "Customer Return",
  transfer_in: "Transfer In",
  transfer_out: "Transfer Out",
  other: "Other",
};

export function StockHistoryDialog({
  open, onOpenChange, productId, productName,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  productId: string;
  productName: string;
}) {
  const { data: movements, isLoading } = useStockHistory(productId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="break-words">Stock History: {productName}</DialogTitle>
        </DialogHeader>

        {isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : !movements || movements.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">
            No stock movements recorded yet
          </p>
        ) : (
          <div className="space-y-2">
            {movements.map((m) => (
              <div
                key={m.id}
                className="flex items-start gap-3 rounded-lg border p-3"
              >
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-sm ${m.quantity_change > 0 ? "bg-success-subtle" : "bg-danger-subtle"}`}>
                  {m.quantity_change > 0 ? (
                    <ArrowUp className="h-4 w-4 text-success" />
                  ) : (
                    <ArrowDown className="h-4 w-4 text-destructive" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-sm font-semibold ${m.quantity_change > 0 ? "text-success" : "text-destructive"}`}>
                      {m.quantity_change > 0 ? "+" : ""}{m.quantity_change}
                    </span>
                    {/* quantity_change is base units; when the movement was
                        entered or rung up in a pack, say so — otherwise a
                        1-box sale reads as a mysterious -4. */}
                    {movementInPacks(m) && (
                      <span className="text-xs text-muted-foreground">
                        ({movementInPacks(m)})
                      </span>
                    )}
                    <Badge variant="outline" className="text-[10px]">
                      {reasonLabels[m.reason] ?? m.reason}
                    </Badge>
                  </div>
                  {m.notes && (
                    <p className="break-words text-xs text-muted-foreground mt-0.5">{m.notes}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-2 mt-1 text-xs text-muted-foreground">
                    <span>
                      {m.profiles
                        ? `${m.profiles.first_name} ${m.profiles.last_name}`
                        : "System"}
                    </span>
                    <span>&middot;</span>
                    <span>
                      {new Date(m.created_at).toLocaleDateString("en-GH", {
                        month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
                      })}
                    </span>
                    {recordedLaterOn(m) && (
                      <>
                        <span>&middot;</span>
                        <span>
                          entered{" "}
                          {new Date(recordedLaterOn(m)!).toLocaleDateString("en-GH", {
                            month: "short", day: "numeric",
                          })}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
