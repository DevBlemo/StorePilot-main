"use client";

import { useState } from "react";
import { Factory, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { useRecipe } from "@/hooks/use-production";
import { produceBatchAction } from "@/lib/production/actions";
import { useAuthStore } from "@/stores/auth-store";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";

interface ProduceBatchDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  recipeId: string;
}

export function ProduceBatchDialog({
  open,
  onOpenChange,
  recipeId,
}: ProduceBatchDialogProps) {
  const { data: recipe } = useRecipe(recipeId);
  const branch = useAuthStore((s) => s.currentBranch);
  const queryClient = useQueryClient();
  const [batches, setBatches] = useState("1");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!branch) {
      toast.error("Switch to a specific branch to produce a batch");
      return;
    }
    const num = parseFloat(batches);
    if (!Number.isFinite(num) || num <= 0) {
      toast.error("Batches must be > 0");
      return;
    }
    setPending(true);
    const result = await produceBatchAction({
      recipe_id: recipeId,
      branch_id: branch.id,
      batches: num,
      notes: notes.trim() || undefined,
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't produce the batch", { description: result.error });
      return;
    }
    toast.success("Batch produced", {
      description: recipe
        ? `${recipe.yield_quantity * num} × ${recipe.products?.name ?? "product"} added to ${branch.name}`
        : undefined,
    });
    queryClient.invalidateQueries({ queryKey: ["production"] });
    queryClient.invalidateQueries({ queryKey: ["inventory"] });
    onOpenChange(false);
    setBatches("1");
    setNotes("");
  }

  const totalOutput = recipe
    ? recipe.yield_quantity * (parseFloat(batches) || 0)
    : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Factory className="h-5 w-5" />
            Produce batch
          </DialogTitle>
          <DialogDescription>
            Deduct ingredients and add the output to {branch?.name ?? "this branch"}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {recipe && (
            <div className="rounded-md border bg-muted/30 p-3 text-sm">
              <p className="font-medium">
                {recipe.products?.name} yields {recipe.yield_quantity}
              </p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {recipe.ingredients.map((i) => (
                  <li key={i.id}>
                    {i.products?.name ?? "Ingredient"} ·{" "}
                    {i.quantity * (parseFloat(batches) || 0)} {i.products?.unit ?? ""}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="batches">Batches</Label>
            <Input
              id="batches"
              type="number"
              min="0.01"
              step="0.01"
              value={batches}
              onChange={(e) => setBatches(e.target.value)}
              autoFocus
            />
            <p className="text-xs text-muted-foreground">
              Total output: {totalOutput} {recipe?.products?.unit ?? ""}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="produceNotes">Notes (optional)</Label>
            <Input
              id="produceNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Lot/batch number, comments"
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
              Produce
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
