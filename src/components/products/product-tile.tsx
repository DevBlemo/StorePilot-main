"use client";

import { Package } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { PRODUCT_COLORS } from "@/components/products/representation-picker";
import type { Product, ProductDisplayShape } from "@/types/database";
import type { StockLevel } from "@/lib/inventory/restock";

interface ProductTileProps {
  product: Pick<
    Product,
    | "id"
    | "name"
    | "base_price"
    | "image_url"
    | "display_color"
    | "display_shape"
  >;
  onSelect: () => void;
  /** Recorded stock at this branch. Out or low shows a badge; the tile
      stays tappable, because the shelf may hold what the record doesn't. */
  stock?: StockLevel;
}

/**
 * The clickable POS terminal grid tile for a single product.
 *
 * Render priority:
 *   1. image_url    → background photo, name + price overlaid at bottom.
 *   2. display_color/display_shape → coloured shape patch with the product
 *      name underneath. (Loyverse parity.)
 *   3. Fallback     → muted square + Package glyph.
 */
export function ProductTile({ product, onSelect, stock }: ProductTileProps) {
  const badge = <StockBadge stock={stock} />;
  if (product.image_url) {
    return (
      <button
        onClick={onSelect}
        className="group relative flex h-32 flex-col overflow-hidden rounded-lg border border-border bg-card text-left hover:border-primary/50 transition-[border-color,transform] active:scale-95"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={product.image_url}
          alt={product.name}
          className="min-h-0 w-full flex-1 bg-muted object-cover"
        />
        {badge}
        <div className="shrink-0 border-t border-border bg-card px-2 py-1.5">
          <p className="text-xs font-medium text-foreground line-clamp-1">
            {product.name}
          </p>
          <p className="text-xs font-semibold text-brand-text">
            GH₵ {product.base_price.toFixed(2)}
          </p>
        </div>
      </button>
    );
  }

  const color = product.display_color ?? PRODUCT_COLORS[0];
  const shape = (product.display_shape ?? null) as ProductDisplayShape | null;

  return (
    <button
      onClick={onSelect}
      className="relative flex flex-col items-center justify-center rounded-lg border border-border bg-card p-4 text-center hover:border-primary/50 transition-[border-color,transform] min-h-24 active:scale-95"
    >
      {badge}
      <div
        className={cn(
          "h-10 w-10 mb-2 flex items-center justify-center",
          shape ? shapeClass(shape) : "rounded-md bg-accent"
        )}
        style={shape ? { backgroundColor: color } : undefined}
      >
        {!shape && <Package className="h-4 w-4 text-brand-text" />}
      </div>
      <span className="text-xs font-medium text-foreground line-clamp-2">
        {product.name}
      </span>
      <span className="text-xs font-semibold text-brand-text mt-1">
        GH₵ {product.base_price.toFixed(2)}
      </span>
    </button>
  );
}

function StockBadge({ stock }: { stock?: StockLevel }) {
  if (!stock || stock.status === "in_stock") return null;
  const out = stock.status === "out_of_stock";
  return (
    <span
      className={cn(
        "absolute right-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none",
        out ? "bg-danger-subtle text-destructive" : "bg-warning-subtle text-warning"
      )}
    >
      {out ? "Out of stock" : `${Number.isInteger(stock.onHand) ? stock.onHand : stock.onHand.toFixed(1)} left`}
    </span>
  );
}

function shapeClass(shape: ProductDisplayShape): string {
  switch (shape) {
    case "circle":
      return "rounded-full";
    case "scallop":
      return "scallop-shape rounded-md";
    case "hexagon":
      return "hexagon-shape";
    default:
      return "rounded-md";
  }
}
