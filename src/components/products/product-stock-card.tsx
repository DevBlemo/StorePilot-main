"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StockAdjustmentDialog } from "@/components/inventory/stock-adjustment-dialog";
import type { ProductStock } from "@/hooks/use-product-activity";
import { STOCK_STATUS_LABELS, stockStatusOf, stockStatusVariant } from "@/lib/inventory/stock-status";
import { formatStockFull } from "@/lib/units";
import type { Product, ProductUnit } from "@/types/database";

/**
 * Stock now: the same figure and the same in-stock / low / out rule as the
 * Inventory page, with the reorder level and what it's worth at cost.
 */
export function ProductStockCard({
  product,
  units,
  stock,
  loading,
}: {
  product: Product;
  units: ProductUnit[] | null | undefined;
  stock: ProductStock | undefined;
  loading: boolean;
}) {
  const queryClient = useQueryClient();
  const [adjustOpen, setAdjustOpen] = useState(false);

  const status = stock ? stockStatusOf(stock.quantity, stock.reorderPoint) : null;
  const value = stock && product.cost_price > 0 ? Math.max(stock.quantity, 0) * product.cost_price : null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Stock</CardTitle>
        {status && product.track_inventory && (
          <Badge variant={stockStatusVariant(status)}>{STOCK_STATUS_LABELS[status]}</Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : !product.track_inventory ? (
          <p className="text-sm text-muted-foreground">Stock isn&apos;t tracked for this product.</p>
        ) : (
          <>
            <div>
              <p className="text-2xl font-semibold tracking-tight tabular-nums">
                {formatStockFull(stock?.quantity ?? 0, product, units)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {stock?.reorderPoint ? `Reorder at ${stock.reorderPoint}` : "No reorder level set"}
                {value !== null && ` · Worth GH₵ ${value.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} at cost`}
              </p>
            </div>
            <Button variant="outline" size="sm" className="w-full" onClick={() => setAdjustOpen(true)}>
              <SlidersHorizontal className="mr-2 h-4 w-4" /> Adjust stock
            </Button>
          </>
        )}
      </CardContent>

      {adjustOpen && (
        <StockAdjustmentDialog
          open={adjustOpen}
          onOpenChange={(open) => {
            setAdjustOpen(open);
            if (!open) queryClient.invalidateQueries({ queryKey: ["product-activity", product.id] });
          }}
          preselectedProductId={product.id}
        />
      )}
    </Card>
  );
}
