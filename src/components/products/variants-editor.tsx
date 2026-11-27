"use client";

import { Layers, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { VariantDraft } from "@/hooks/use-products";

interface VariantsEditorProps {
  variants: VariantDraft[];
  onChange: (next: VariantDraft[]) => void;
  basePrice: number;
  disabled?: boolean;
}

/**
 * Inline editor for product variants. The parent owns the draft array and
 * passes the base price so we can show the effective sale price next to each
 * row's price-adjustment input.
 */
export function VariantsEditor({
  variants,
  onChange,
  basePrice,
  disabled,
}: VariantsEditorProps) {
  const empty = variants.length === 0;

  function add() {
    onChange([
      ...variants,
      { name: "", price_adjustment: 0 },
    ]);
  }

  function patch(idx: number, p: Partial<VariantDraft>) {
    onChange(variants.map((v, i) => (i === idx ? { ...v, ...p } : v)));
  }

  function remove(idx: number) {
    onChange(variants.filter((_, i) => i !== idx));
  }

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Label className="text-base flex items-center gap-2">
            <Layers className="h-4 w-4" /> Variants
          </Label>
          <p className="text-xs text-muted-foreground mt-1">
            Use variants if an item has different sizes, colours or other
            options.
          </p>
        </div>
      </div>

      {empty ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={add}
          disabled={disabled}
        >
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Add variants
        </Button>
      ) : (
        <div className="space-y-2">
          {variants.map((v, idx) => {
            const adj = Number.isFinite(v.price_adjustment)
              ? v.price_adjustment
              : 0;
            const effective = basePrice + adj;
            return (
              <div
                key={v.id ?? `new-${idx}`}
                className="rounded-md border p-3 space-y-2"
              >
                <div className="flex items-end gap-2">
                  <div className="flex-1 space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      Variant name
                    </Label>
                    <Input
                      value={v.name}
                      onChange={(e) => patch(idx, { name: e.target.value })}
                      placeholder="e.g. Large · Red"
                      disabled={disabled}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-destructive"
                    onClick={() => remove(idx)}
                    disabled={disabled}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      Price adjustment
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={Number.isFinite(v.price_adjustment) ? v.price_adjustment : 0}
                      onChange={(e) =>
                        patch(idx, {
                          price_adjustment: parseFloat(e.target.value) || 0,
                        })
                      }
                      placeholder="0.00"
                      disabled={disabled}
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Sells for{" "}
                  <span className="font-semibold text-foreground">
                    GH₵ {Math.max(0, effective).toFixed(2)}
                  </span>
                  {adj !== 0 && (
                    <>
                      {" "}
                      (base GH₵ {basePrice.toFixed(2)}{" "}
                      {adj > 0 ? "+" : ""}
                      {adj.toFixed(2)})
                    </>
                  )}
                </p>
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={add}
            disabled={disabled}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Add another variant
          </Button>
        </div>
      )}
    </div>
  );
}
