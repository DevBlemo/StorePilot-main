"use client";

import { useState } from "react";
import { Loader2, Plus, X, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { useBranches } from "@/hooks/use-branches";
import { useProducts } from "@/hooks/use-products";
import { createTransferAction } from "@/lib/transfers/actions";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";

interface TransferCreateDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

type Line = { product_id: string; quantity: string };

export function TransferCreateDialog({
  open,
  onOpenChange,
}: TransferCreateDialogProps) {
  const { data: branches } = useBranches();
  const { data: products } = useProducts();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([{ product_id: "", quantity: "" }]);
  const [pending, setPending] = useState(false);

  function addLine() {
    setLines([...lines, { product_id: "", quantity: "" }]);
  }
  function removeLine(idx: number) {
    setLines(lines.length === 1 ? lines : lines.filter((_, i) => i !== idx));
  }
  function patchLine(idx: number, patch: Partial<Line>) {
    setLines(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!source || !destination) {
      toast.error("Pick a source and destination branch");
      return;
    }
    if (source === destination) {
      toast.error("Source and destination must be different branches");
      return;
    }
    const items = lines
      .filter((l) => l.product_id && parseFloat(l.quantity) > 0)
      .map((l) => ({
        product_id: l.product_id,
        quantity: parseFloat(l.quantity),
      }));
    if (!items.length) {
      toast.error("Add at least one line with a product and quantity");
      return;
    }
    setPending(true);
    const result = await createTransferAction({
      source_branch_id: source,
      destination_branch_id: destination,
      items,
      notes: notes.trim() || undefined,
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't create the transfer", { description: result.error });
      return;
    }
    toast.success("Transfer created", {
      description: "Saved as a draft — stock moves when you ship it.",
    });
    queryClient.invalidateQueries({ queryKey: ["transfers"] });
    onOpenChange(false);
    router.push(`/inventory/transfers/${result.transfer_id}`);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Truck className="h-5 w-5" />
            New transfer
          </DialogTitle>
          <DialogDescription>
            Move stock from one branch to another. The transfer is created as
            a draft. Stock isn&apos;t moved until you ship it.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>From</Label>
              <Select value={source} onValueChange={setSource}>
                <SelectTrigger>
                  <SelectValue placeholder="Source branch" />
                </SelectTrigger>
                <SelectContent>
                  {branches?.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>To</Label>
              <Select value={destination} onValueChange={setDestination}>
                <SelectTrigger>
                  <SelectValue placeholder="Destination branch" />
                </SelectTrigger>
                <SelectContent>
                  {branches?.map((b) => (
                    <SelectItem
                      key={b.id}
                      value={b.id}
                      disabled={b.id === source}
                    >
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Items</Label>
            {lines.map((line, idx) => (
              <div key={idx} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Select
                    value={line.product_id}
                    onValueChange={(v) => patchLine(idx, { product_id: v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pick product" />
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
                <Input
                  type="number"
                  min="0.001"
                  step="0.001"
                  className="w-24 shrink-0 sm:w-28"
                  placeholder="Qty"
                  value={line.quantity}
                  onChange={(e) => patchLine(idx, { quantity: e.target.value })}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Remove line"
                  className="h-10 w-10 shrink-0 sm:h-9 sm:w-9"
                  onClick={() => removeLine(idx)}
                  disabled={lines.length === 1}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={addLine}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add line
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="transferNotes">Notes (optional)</Label>
            <Input
              id="transferNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Reason for transfer / shipper notes"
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
              Create draft
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
