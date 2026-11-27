"use client";

import { useState } from "react";
import { Loader2, Plus, X, Beaker } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { useProducts } from "@/hooks/use-products";
import { useRecipe } from "@/hooks/use-production";
import { upsertRecipeAction } from "@/lib/production/actions";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import type { RecipeWithProduct } from "@/hooks/use-production";

interface RecipeFormDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  recipe?: RecipeWithProduct | null;
}

type Line = { product_id: string; quantity: string };

export function RecipeFormDialog(props: RecipeFormDialogProps) {
  // Remount the body on each open so the form re-initialises from the
  // current recipe — avoids a setState-in-effect pattern.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open && <RecipeFormBody {...props} />}
    </Dialog>
  );
}

function RecipeFormBody({ onOpenChange, recipe }: RecipeFormDialogProps) {
  const { data: products } = useProducts();
  const { data: existingDetail } = useRecipe(recipe?.id);
  const queryClient = useQueryClient();

  const initialLines: Line[] = recipe && existingDetail
    ? existingDetail.ingredients.map((i) => ({
        product_id: i.product_id,
        quantity: i.quantity.toString(),
      }))
    : [{ product_id: "", quantity: "" }];

  const [productId, setProductId] = useState(recipe?.product_id ?? "");
  const [yieldQty, setYieldQty] = useState(
    recipe ? recipe.yield_quantity.toString() : "1"
  );
  const [notes, setNotes] = useState(recipe?.notes ?? "");
  const [lines, setLines] = useState<Line[]>(initialLines);
  const [pending, setPending] = useState(false);

  function patchLine(idx: number, patch: Partial<Line>) {
    setLines(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }
  function addLine() {
    setLines([...lines, { product_id: "", quantity: "" }]);
  }
  function removeLine(idx: number) {
    setLines(lines.length === 1 ? lines : lines.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!productId) {
      toast.error("Pick the product this recipe produces");
      return;
    }
    const yieldNum = parseFloat(yieldQty);
    if (!Number.isFinite(yieldNum) || yieldNum <= 0) {
      toast.error("Yield must be > 0");
      return;
    }
    const ingredients = lines
      .filter((l) => l.product_id && parseFloat(l.quantity) > 0)
      .map((l) => ({
        product_id: l.product_id,
        quantity: parseFloat(l.quantity),
      }));

    if (!ingredients.length) {
      toast.error("Add at least one ingredient");
      return;
    }

    setPending(true);
    const result = await upsertRecipeAction({
      product_id: productId,
      yield_quantity: yieldNum,
      ingredients,
      notes: notes.trim() || undefined,
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't save the recipe", { description: result.error });
      return;
    }
    toast.success(recipe ? "Recipe updated" : "Recipe created");
    queryClient.invalidateQueries({ queryKey: ["production"] });
    onOpenChange(false);
  }

  return (
    <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Beaker className="h-5 w-5" />
          {recipe ? "Edit recipe" : "New recipe"}
        </DialogTitle>
        <DialogDescription>
          Define the ingredients consumed and quantity produced when this
          recipe is run.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Output product</Label>
              <Select
                value={productId}
                onValueChange={setProductId}
                disabled={!!recipe}
              >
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
              <Label htmlFor="yieldQty">Yield per batch</Label>
              <Input
                id="yieldQty"
                type="number"
                min="0.001"
                step="0.001"
                value={yieldQty}
                onChange={(e) => setYieldQty(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Ingredients</Label>
            {lines.map((line, idx) => (
              <div key={idx} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Select
                    value={line.product_id}
                    onValueChange={(v) => patchLine(idx, { product_id: v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pick ingredient" />
                    </SelectTrigger>
                    <SelectContent>
                      {products
                        ?.filter((p) => p.id !== productId)
                        .map((p) => (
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
                  placeholder="Qty per batch"
                  value={line.quantity}
                  onChange={(e) => patchLine(idx, { quantity: e.target.value })}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Remove ingredient"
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
              Add ingredient
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="recipeNotes">Notes (optional)</Label>
            <Input
              id="recipeNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Method, prep instructions, etc."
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
            {recipe ? "Save changes" : "Create recipe"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
