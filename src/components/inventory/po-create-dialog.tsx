"use client";

import { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { useSuppliers } from "@/hooks/use-suppliers";
import { useProducts } from "@/hooks/use-products";
import { useCreatePurchaseOrder } from "@/hooks/use-purchase-orders";
import { toast } from "@/lib/toast";

type POLine = { product_id: string; quantity: string; unit_cost: string };

export function POCreateDialog({
  open, onOpenChange,
}: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data: suppliers } = useSuppliers();
  const { data: products } = useProducts();
  const createPO = useCreatePurchaseOrder();

  const [supplierId, setSupplierId] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<POLine[]>([
    { product_id: "", quantity: "", unit_cost: "" },
  ]);
  function addLine() {
    setLines([...lines, { product_id: "", quantity: "", unit_cost: "" }]);
  }

  function removeLine(idx: number) {
    setLines(lines.filter((_, i) => i !== idx));
  }

  function updateLine(idx: number, field: keyof POLine, value: string) {
    setLines(lines.map((l, i) => (i === idx ? { ...l, [field]: value } : l)));
  }

  // Auto-fill cost price when product is selected
  function selectProduct(idx: number, productId: string) {
    const product = products?.find((p) => p.id === productId);
    setLines(
      lines.map((l, i) =>
        i === idx
          ? { ...l, product_id: productId, unit_cost: product?.cost_price?.toString() ?? "" }
          : l
      )
    );
  }

  const total = lines.reduce((sum, l) => {
    const q = parseFloat(l.quantity) || 0;
    const c = parseFloat(l.unit_cost) || 0;
    return sum + q * c;
  }, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!supplierId) { toast.error("Select a supplier"); return; }
    const validLines = lines.filter(
      (l) => l.product_id && parseFloat(l.quantity) > 0 && parseFloat(l.unit_cost) >= 0
    );
    if (validLines.length === 0) { toast.error("Add at least one product"); return; }

    try {
      await createPO.mutateAsync({
        supplier_id: supplierId,
        notes: notes.trim() || undefined,
        items: validLines.map((l) => ({
          product_id: l.product_id,
          quantity: parseFloat(l.quantity),
          unit_cost: parseFloat(l.unit_cost),
        })),
      });
      toast.success("Purchase order created", {
        description: suppliers?.find((s) => s.id === supplierId)?.name,
      });
      // Reset
      setSupplierId("");
      setNotes("");
      setLines([{ product_id: "", quantity: "", unit_cost: "" }]);
      onOpenChange(false);
    } catch (err) {
      toast.error("Couldn't create the purchase order", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create Purchase Order</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Supplier *</Label>
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger><SelectValue placeholder="Select supplier" /></SelectTrigger>
              <SelectContent>
                {suppliers?.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Line items */}
          <div className="space-y-2">
            <Label>Products</Label>
            {lines.map((line, idx) => (
              // Phones: the product picker takes its own line; qty, cost and
              // remove share the line below.
              <div key={idx} className="flex flex-wrap gap-2 items-end sm:flex-nowrap">
                <div className="min-w-0 grow basis-full sm:basis-0">
                  {idx === 0 && <p className="text-xs text-muted-foreground mb-1">Product</p>}
                  <Select value={line.product_id} onValueChange={(v) => selectProduct(idx, v)}>
                    <SelectTrigger className="h-9 text-sm">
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
                <div className="min-w-0 flex-1 sm:w-20 sm:flex-none">
                  {idx === 0 && <p className="text-xs text-muted-foreground mb-1">Qty</p>}
                  <Input
                    type="number" min="1" step="1"
                    value={line.quantity}
                    onChange={(e) => updateLine(idx, "quantity", e.target.value)}
                    placeholder="0" className="h-9 text-sm"
                  />
                </div>
                <div className="min-w-0 flex-1 sm:w-24 sm:flex-none">
                  {idx === 0 && <p className="text-xs text-muted-foreground mb-1">Unit Cost</p>}
                  <Input
                    type="number" min="0" step="0.01"
                    value={line.unit_cost}
                    onChange={(e) => updateLine(idx, "unit_cost", e.target.value)}
                    placeholder="0.00" className="h-9 text-sm"
                  />
                </div>
                <Button
                  type="button" variant="ghost" size="icon" aria-label="Remove line" className="h-9 w-9 shrink-0"
                  onClick={() => removeLine(idx)}
                  disabled={lines.length === 1}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={addLine}>
              <Plus className="mr-1 h-3 w-3" /> Add Line
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label>Notes (optional)</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Order notes" />
          </div>

          <div className="flex flex-col gap-3 pt-2 border-t sm:flex-row sm:justify-between sm:items-center">
            <p className="text-sm font-semibold">Total: GH₵ {total.toFixed(2)}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" disabled={createPO.isPending}>
                {createPO.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create Purchase Order
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
