"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, Loader2, PackagePlus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DuplicateCheck, DuplicateMatch } from "@/lib/products/actions";

/**
 * Shown in the Add Product form when the name belongs to a product that is
 * already there. The point is the next step, not the refusal: the usual
 * reason someone re-adds a product is that more of it arrived, so "Add stock"
 * is the first thing offered.
 */
export function DuplicateProductPanel({
  check,
  pending,
  onAddStock,
  onRestore,
  onConfirmDifferent,
  onChangeName,
}: {
  check: DuplicateCheck;
  pending: boolean;
  onAddStock: (match: DuplicateMatch) => void;
  onRestore: (match: DuplicateMatch) => void;
  onConfirmDifferent: () => void;
  onChangeName: () => void;
}) {
  const heading =
    check.kind === "exact"
      ? "This product is already in your list"
      : check.kind === "archived"
        ? "A product with this name was removed earlier"
        : check.matches.length === 1
          ? "This looks like a product you already have"
          : "This looks like products you already have";

  const explanation =
    check.kind === "exact"
      ? "Adding it again would split its stock and sales across two products. If more of it arrived, add the stock to the one you have."
      : check.kind === "archived"
        ? "Restore it to keep its sales and stock history together, or create a new product if this really is a different one."
        : "Check the name. If it's the same product, use the existing one. If it's a different product, you can still save it.";

  // The form is long and Save is at the bottom; bring the answer into view.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [check]);

  return (
    <div ref={ref} role="alert" className="space-y-3 rounded-lg border border-warning/40 bg-warning-subtle p-3">
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
          {heading}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">{explanation}</p>
      </div>

      <ul className="space-y-2">
        {check.matches.map((m) => (
          <li
            key={m.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2"
          >
            <div className="min-w-0">
              <p className="break-words text-sm font-medium">{m.name}</p>
              <p className="text-xs text-muted-foreground">
                GH₵ {m.base_price.toFixed(2)}
                {m.quantity !== null &&
                  ` · ${m.quantity.toLocaleString()} in stock`}
                {!m.is_active && " · Removed"}
              </p>
            </div>
            {m.is_active ? (
              m.track_inventory && (
                <Button
                  type="button"
                  size="sm"
                  variant={check.kind === "exact" ? "default" : "outline"}
                  disabled={pending}
                  onClick={() => onAddStock(m)}
                >
                  <PackagePlus className="mr-1.5 h-3.5 w-3.5" /> Add stock to this
                </Button>
              )
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={pending}
                onClick={() => onRestore(m)}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Restore it
              </Button>
            )}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onChangeName}>
          Change the name
        </Button>
        {check.kind !== "exact" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={onConfirmDifferent}
          >
            {pending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            {check.kind === "archived"
              ? "Create a new product anyway"
              : "It's a different product, save it"}
          </Button>
        )}
      </div>
    </div>
  );
}
