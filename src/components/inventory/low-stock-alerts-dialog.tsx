"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { useUpdateInventory, type InventoryWithProduct } from "@/hooks/use-inventory";
import { useProductUnits } from "@/hooks/use-product-units";
import { toast } from "@/lib/toast";
import {
  buildSaleUnits,
  findUnit,
  formatStockFull,
  pluralise,
  toBaseQuantity,
  fromBaseQuantity,
  stockUnit,
} from "@/lib/units";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * When to warn about a product running low, and how many to reorder.
 *
 * Deliberately NOT the stock number. That changes only through Stock
 * Adjustment, sales, deliveries and stock counts, each of which leaves a
 * record. This window used to overwrite it directly with none, which is how
 * stock can go missing without anyone being able to see it.
 */
interface LowStockAlertsDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  item: InventoryWithProduct | null;
}

export function LowStockAlertsDialog({ open, onOpenChange, item }: LowStockAlertsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        {open && item ? (
          <AlertsForm
            key={item.id}
            item={item}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AlertsForm({
  item,
  onDone,
}: {
  item: InventoryWithProduct;
  onDone: () => void;
}) {
  const updateInventory = useUpdateInventory();
  const { data: configuredUnits } = useProductUnits(item.product_id);

  const product = { unit: item.products?.unit ?? "unit" };
  const units = buildSaleUnits(product, configuredUnits);
  // Open in whatever unit the shop reads its stock in — retyping 20 packets
  // when the shelf label says 5 boxes is the exact friction this removes.
  const preferred = stockUnit(product, configuredUnits);

  const [unitCode, setUnitCode] = useState<string | null>(preferred.code);
  const activeUnit = findUnit(units, unitCode) ?? units[0];
  const factor = activeUnit.factor;

  // Both inputs are held in the DISPLAY unit and converted on save; the
  // stored columns stay in base units, as every other stock writer expects.
  const [reorderPoint, setReorderPoint] = useState(
    fromBaseQuantity(item.reorder_point, preferred.factor).toString()
  );
  const [reorderQty, setReorderQty] = useState(
    fromBaseQuantity(item.reorder_qty, preferred.factor).toString()
  );

  /** Re-express the typed figures when the unit dropdown changes, so the
      numbers on screen keep meaning the same amount of stock. */
  function switchUnit(nextCode: string | null) {
    const next = findUnit(units, nextCode) ?? units[0];
    const convert = (value: string) => {
      const parsed = parseFloat(value);
      if (!Number.isFinite(parsed)) return value;
      return fromBaseQuantity(
        toBaseQuantity(parsed, factor),
        next.factor
      ).toString();
    };
    setReorderPoint(convert(reorderPoint));
    setReorderQty(convert(reorderQty));
    setUnitCode(nextCode);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const rp = parseFloat(reorderPoint);
    const rq = parseFloat(reorderQty);

    if (isNaN(rp) || rp < 0) { toast.error("Alert level must be 0 or more"); return; }

    try {
      await updateInventory.mutateAsync({
        id: item.id,
        reorder_point: toBaseQuantity(rp, factor),
        reorder_qty: isNaN(rq) ? 0 : toBaseQuantity(rq, factor),
      });
      toast.success("Low-stock alert saved", {
        description: item.products?.name ?? undefined,
      });
      onDone();
    } catch (err) {
      toast.error("Couldn't save the alert", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Low-stock alerts</DialogTitle>
        <DialogDescription>{item.products?.name ?? "Product"}</DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Unit selector only exists once a pack size is configured. */}
        {units.length > 1 && (
          <div className="space-y-1.5">
            <Label>Count in</Label>
            <Select
              value={unitCode ?? "__base__"}
              onValueChange={(v) => switchUnit(v === "__base__" ? null : v)}
            >
              <SelectTrigger>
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
          </div>
        )}

        <div className="rounded-md bg-muted px-3 py-2 text-sm">
          <span className="text-muted-foreground">In stock now: </span>
          <span className="font-medium">
            {formatStockFull(Number(item.quantity), product, configuredUnits)}
          </span>
          <p className="text-xs text-muted-foreground">
            To change this, use Stock Adjustment, so the change is recorded.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Alert me at</Label>
            <Input
              type="number" step="any" min="0"
              value={reorderPoint}
              onChange={(e) => setReorderPoint(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Warns you when stock falls to this</p>
          </div>
          <div className="space-y-1.5">
            <Label>Reorder amount</Label>
            <Input
              type="number" step="any" min="0"
              value={reorderQty}
              onChange={(e) => setReorderQty(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">How many you usually buy</p>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
          <Button type="submit" disabled={updateInventory.isPending}>
            {updateInventory.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
