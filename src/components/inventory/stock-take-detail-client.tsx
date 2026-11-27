"use client";

import { createSearcher } from "@/lib/utils/ranked-search";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ClipboardList,
  Loader2,
  PackagePlus,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  useStockTake,
  useStockTakeCatalogueSearch,
  stockTakeKeys,
} from "@/hooks/use-stocktakes";
import {
  recordCountAction,
  submitStockTakeAction,
  cancelStockTakeAction,
  addStockTakeLineAction,
} from "@/lib/stocktakes/actions";
import { toast } from "@/lib/toast";
import { useQueryClient } from "@tanstack/react-query";
import type { StockTakeStatus } from "@/types/database";

const STATUS_VARIANT: Record<StockTakeStatus, "default" | "success" | "secondary" | "destructive"> = {
  draft: "secondary",
  submitted: "success",
  cancelled: "destructive",
};

/** Show quantities without artificial decimals: 100, not 100.00. */
const fmt = (n: number) => Number(n.toFixed(3)).toString();

type StockTakeItemRow = {
  products?: { name: string } | null;
};
const stockTakeItemSearcher = createSearcher<StockTakeItemRow>((i) => [
  { value: i.products?.name, weight: 3 },
]);

export function StockTakeDetailClient({ stockTakeId }: { stockTakeId: string }) {
  const { data: take, isLoading } = useStockTake(stockTakeId);
  const queryClient = useQueryClient();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [savingItem, setSavingItem] = useState<string | null>(null);
  const [submittingType, setSubmittingType] = useState<"submit" | "cancel" | null>(null);
  const [addingProduct, setAddingProduct] = useState<string | null>(null);

  // Local edit state — debounced auto-save on blur per row.
  const [counts, setCounts] = useState<Record<string, string>>({});

  // Ranked like every product search: names starting with the words first,
  // and each word may match anywhere in the name.
  const filteredItems = useMemo(() => {
    if (!take) return [];
    return stockTakeItemSearcher.search(take.items, search);
  }, [take, search]);

  // The same search also sweeps the branch catalogue, so a product that
  // wasn't seeded into this stocktake (wrong category scope, no stock row
  // yet) can be pulled in instead of dead-ending at "no results".
  const isDraftTake = take?.status === "draft";
  const { data: catalogueMatches } = useStockTakeCatalogueSearch(
    isDraftTake ? take?.branches?.id : undefined,
    search
  );
  const addableProducts = useMemo(() => {
    if (!take || !catalogueMatches) return [];
    const inTake = new Set(take.items.map((i) => i.product_id));
    return catalogueMatches.filter((p) => !inTake.has(p.id));
  }, [take, catalogueMatches]);

  if (isLoading || !take) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const isDraft = take.status === "draft";
  const counted = take.items.filter((i) => i.is_counted).length;
  const total = take.items.length;
  const pendingChanges = take.items.reduce((sum, i) => {
    if (!i.is_counted || i.counted_qty == null) return sum;
    return sum + (i.counted_qty - i.expected_qty);
  }, 0);

  async function saveCount(itemId: string) {
    const raw = counts[itemId];
    if (raw === undefined || raw === "") return;
    const qty = parseFloat(raw);
    if (!Number.isFinite(qty) || qty < 0) return;
    // Re-saving the number that's already on the line is a no-op.
    const item = take?.items.find((i) => i.id === itemId);
    if (item?.is_counted && item.counted_qty === qty) return;
    setSavingItem(itemId);
    const result = await recordCountAction(itemId, qty);
    setSavingItem(null);
    if (!result.ok) {
      toast.error("Couldn't save the count", {
        description: item?.products?.name
          ? `${item.products.name}: ${result.error}`
          : result.error,
      });
    } else {
      queryClient.invalidateQueries({
        queryKey: ["stock_takes", "detail", stockTakeId],
      });
      // Drop the local draft so the input falls back to the saved count —
      // which stays editable until the stocktake is finished.
      setCounts((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
    }
  }

  async function addLine(productId: string) {
    setAddingProduct(productId);
    const result = await addStockTakeLineAction({
      stock_take_id: stockTakeId,
      product_id: productId,
    });
    setAddingProduct(null);
    if (!result.ok) {
      toast.error("Couldn't add the product", { description: result.error });
      return;
    }
    toast.success("Product added to the stocktake", {
      description: addableProducts.find((p) => p.id === productId)?.name,
    });
    setSearch("");
    queryClient.invalidateQueries({
      queryKey: stockTakeKeys.detail(stockTakeId),
    });
  }

  async function handleSubmit() {
    const corrections =
      take?.items.filter(
        (i) =>
          i.is_counted &&
          i.counted_qty != null &&
          Math.abs(i.counted_qty - i.expected_qty) >= 0.005
      ).length ?? 0;
    const ok = confirm(
      corrections === 0
        ? "Finish this stocktake? All your counts match the system, so no stock will change."
        : `Finish this stocktake? Stock for ${corrections} product${corrections === 1 ? "" : "s"} will be updated to match your counts. This can't be undone.`
    );
    if (!ok) return;
    setSubmittingType("submit");
    const result = await submitStockTakeAction(stockTakeId);
    setSubmittingType(null);
    if (!result.ok) {
      toast.error("Couldn't finish the stocktake", { description: result.error });
    } else {
      toast.success("Stocktake finished", {
        description:
          corrections === 0
            ? "All counts matched — no stock changed."
            : `Stock updated for ${corrections} product${corrections === 1 ? "" : "s"}.`,
      });
      queryClient.invalidateQueries({ queryKey: ["stock_takes"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    }
  }

  async function handleCancel() {
    if (!confirm("Cancel this stocktake? No adjustments will be posted.")) return;
    setSubmittingType("cancel");
    const result = await cancelStockTakeAction(stockTakeId);
    setSubmittingType(null);
    if (!result.ok) {
      toast.error("Couldn't cancel the stocktake", { description: result.error });
    } else {
      toast.success("Stocktake cancelled");
      queryClient.invalidateQueries({ queryKey: ["stock_takes"] });
      router.push("/inventory/stock-takes");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to stock counts" asChild>
          <Link href="/inventory/stock-takes">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold">
              Stocktake #{take.id.slice(0, 8).toUpperCase()}
            </h1>
            <Badge variant={STATUS_VARIANT[take.status]}>{take.status}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {take.branches?.name ?? "Branch"} ·{" "}
            <span>
              {counted}/{total} counted
            </span>
            {!isDraft && pendingChanges !== 0 && (
              <>
                {" · "}
                {pendingChanges > 0
                  ? `${fmt(pendingChanges)} more counted than the system had`
                  : `${fmt(-pendingChanges)} fewer counted than the system had`}
              </>
            )}
          </p>
        </div>
        {isDraft && (
          // Phones: actions take their own full-width row under the title.
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button
              variant="destructive"
              size="sm"
              onClick={handleCancel}
              disabled={submittingType !== null}
            >
              <X className="mr-2 h-4 w-4" /> Cancel
            </Button>
            <Button
              size="sm"
              className="flex-1 sm:flex-none"
              onClick={handleSubmit}
              disabled={submittingType !== null || counted === 0}
            >
              {submittingType === "submit" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCheck className="mr-2 h-4 w-4" />
              )}
              Finish &amp; update stock ({counted})
            </Button>
          </div>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ClipboardList className="h-4 w-4" /> Lines
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              placeholder="Search by product..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>

          {isDraft && total > 0 && (
            <p className="text-xs text-muted-foreground">
              Type what you physically counted next to each product. You can
              change any number as often as you like — nothing touches your
              stock records until you press &ldquo;Finish &amp; update
              stock&rdquo;.
            </p>
          )}

          {total === 0 && (
            <div className="rounded-md border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
              No products are in this stocktake yet. Search your catalogue
              above to add the ones you want to count.
            </div>
          )}

          {total > 0 && filteredItems.length === 0 && addableProducts.length === 0 && (
            <div className="rounded-md border border-dashed px-4 py-4 text-center text-sm text-muted-foreground">
              Nothing matches &ldquo;{search}&rdquo; — not in this stocktake or
              your catalogue.
            </div>
          )}

          <div className="space-y-2 max-h-[60vh] overflow-y-auto">
            {filteredItems.map((item) => {
              const variance =
                item.is_counted && item.counted_qty !== null && item.counted_qty !== undefined
                  ? item.counted_qty - item.expected_qty
                  : null;
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center gap-3 rounded-md border p-3"
                >
                  {/* Phones: the name takes the whole first line and the
                      count controls drop below it. */}
                  <div className="grow basis-full min-w-0 sm:basis-0">
                    <p className="text-sm font-medium truncate">
                      {item.products?.name ?? "Unknown"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      
                      In the system: {fmt(item.expected_qty)}
                      {item.is_counted && item.counted_qty != null
                        ? ` · You counted: ${fmt(item.counted_qty)}`
                        : ""}
                    </p>
                  </div>
                  {item.is_counted && variance !== null && (
                    <Badge
                      variant={
                        Math.abs(variance) < 0.005
                          ? "success"
                          : variance > 0
                            ? "warning"
                            : "destructive"
                      }
                      className="shrink-0"
                    >
                      {Math.abs(variance) < 0.005
                        ? "Matches"
                        : variance > 0
                          ? `${fmt(variance)} extra`
                          : `${fmt(-variance)} missing`}
                    </Badge>
                  )}
                  {isDraft && (
                    <>
                      <Input
                        type="number"
                        min="0"
                        step="0.001"
                        aria-label={`Count for ${item.products?.name ?? "product"}`}
                        className="ml-auto w-24 h-10 text-sm text-right sm:ml-0 sm:h-8"
                        placeholder="Count"
                        value={
                          counts[item.id] ??
                          (item.is_counted && item.counted_qty != null
                            ? fmt(item.counted_qty)
                            : "")
                        }
                        onChange={(e) =>
                          setCounts({ ...counts, [item.id]: e.target.value })
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            saveCount(item.id);
                          }
                        }}
                        onBlur={() => saveCount(item.id)}
                        disabled={savingItem === item.id}
                      />
                      {savingItem === item.id ? (
                        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                      ) : (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Save count"
                          className="h-10 w-10 sm:h-8 sm:w-8"
                          onClick={() => saveCount(item.id)}
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {isDraft && addableProducts.length > 0 && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-xs font-medium text-muted-foreground">
                In your catalogue but not in this stocktake
              </p>
              {addableProducts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-3 rounded-md border border-dashed p-3"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{p.name}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => addLine(p.id)}
                    disabled={addingProduct !== null}
                  >
                    {addingProduct === p.id ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <PackagePlus className="mr-2 h-4 w-4" />
                    )}
                    Add to count
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {take.notes && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Notes</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm whitespace-pre-line">{take.notes}</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
