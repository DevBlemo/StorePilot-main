"use client";

import { createSearcher } from "@/lib/utils/ranked-search";
import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Warehouse,
  Plus,
  Loader2,
  AlertTriangle,
  Package,
  ClipboardList,
  History,
  Search,
  MoreVertical,
  Bell,
  Trash2,
  PackagePlus,
  Layers,
  CheckCircle2,
  XCircle,
  FileDown,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useInventory, useDeleteInventory, type InventoryWithProduct } from "@/hooks/use-inventory";
import { useBranchProductUnits } from "@/hooks/use-product-units";
import { formatStock, formatStockDetail } from "@/lib/units";
import {
  aggregatedStockStatus,
  stockStatusOf,
  stockStatusVariant,
  STOCK_STATUS_LABELS,
  type StockStatus,
  type StockStatusFilter,
} from "@/lib/inventory/stock-status";
import {
  printStockReport,
  type StockReportRow,
} from "@/lib/inventory/stock-report";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";
import { StockAdjustmentDialog } from "@/components/inventory/stock-adjustment-dialog";
import { StockHistoryDialog } from "@/components/inventory/stock-history-dialog";
import { LowStockAlertsDialog } from "@/components/inventory/low-stock-alerts-dialog";

type AggregatedRow = {
  product_id: string;
  product_name: string;
  product_unit: string;
  total_quantity: number;
  branch_count: number;
  out_of_stock_branches: number;
  low_stock_branches: number;
};

const inventorySearcher = createSearcher<InventoryWithProduct>((i) => [
  { value: i.products?.name, weight: 3 },
  { value: i.products?.unit, weight: 0.5 },
  { value: (i as { branches?: { name?: string } | null }).branches?.name, weight: 0.5 },
]);

const aggregatedSearcher = createSearcher<AggregatedRow>((r) => [
  { value: r.product_name, weight: 3 },
  { value: r.product_unit, weight: 0.5 },
]);

export function InventoryPageClient() {
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustProductId, setAdjustProductId] = useState<string | undefined>();
  const [editingItem, setEditingItem] = useState<InventoryWithProduct | null>(null);
  const [historyProduct, setHistoryProduct] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  // ?status=low_stock|out_of_stock lets Home's "Running low" open this
  // page already filtered.
  const statusParam = useSearchParams().get("status");
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>(
    statusParam === "low_stock" || statusParam === "out_of_stock" ? statusParam : "all"
  );

  const branch = useAuthStore((s) => s.currentBranch);
  const orgName = useAuthStore((s) => s.organisation?.name);
  const isAllBranches = branch === null;
  const { data: inventory, isLoading, error } = useInventory();
  const { data: productUnits } = useBranchProductUnits();
  const deleteInventory = useDeleteInventory();

  /**
   * Render one row's stock the way the shop counts it.
   *
   * `quantity` is always base units; this is the only thing standing between
   * that and a pharmacist reading "20" when they have five boxes on the
   * shelf. Products with no pack size fall through to the plain number they
   * have always shown.
   */
  function stockLines(productId: string, unit: string, quantity: number) {
    const product = { unit };
    const units = productUnits?.get(productId);
    return {
      main: formatStock(quantity, product, units),
      detail: formatStockDetail(quantity, product, units),
    };
  }

  // In single-branch mode rows are unique per product. In All Branches mode
  // they multiply (one row per product per branch) — group on the client.
  const aggregated: AggregatedRow[] = useMemo(() => {
    if (!isAllBranches || !inventory) return [];
    const byProduct = new Map<string, AggregatedRow>();
    for (const row of inventory) {
      const existing = byProduct.get(row.product_id);
      const isOos = row.quantity <= 0;
      const isLow = row.quantity > 0 && row.quantity <= row.reorder_point;
      if (existing) {
        existing.total_quantity += row.quantity;
        existing.branch_count += 1;
        if (isOos) existing.out_of_stock_branches += 1;
        if (isLow) existing.low_stock_branches += 1;
      } else {
        byProduct.set(row.product_id, {
          product_id: row.product_id,
          product_name: row.products?.name ?? "Unknown",
          product_unit: row.products?.unit ?? "units",
          total_quantity: row.quantity,
          branch_count: 1,
          out_of_stock_branches: isOos ? 1 : 0,
          low_stock_branches: isLow ? 1 : 0,
        });
      }
    }
    return Array.from(byProduct.values()).sort((a, b) =>
      a.product_name.localeCompare(b.product_name)
    );
  }, [inventory, isAllBranches]);

  // ── Search first, then status ──────────────────────────────────────────
  // Order matters. The summary cards count over the SEARCH-filtered set but
  // before the status filter, which is what keeps "3 Low stock" honest while
  // a search is active and stops the other two cards reading zero the moment
  // one of them is clicked.
  // Ranked, every word matching somewhere: "towel blue" finds "Blue
  // Saloon Towel". (It used to need the exact phrase as one substring.)
  const searched = useMemo(
    () => inventorySearcher.search(inventory ?? [], deferredSearch),
    [inventory, deferredSearch]
  );

  const searchedAggregated = useMemo(
    () => aggregatedSearcher.search(aggregated, deferredSearch),
    [aggregated, deferredSearch]
  );

  /** Status of a row, by the same rule the badge and the cards use. */
  const statusOfRow = (item: InventoryWithProduct) =>
    stockStatusOf(item.quantity, item.reorder_point);
  const statusOfAggregated = (row: AggregatedRow) =>
    aggregatedStockStatus(row.total_quantity, row.low_stock_branches);

  const filtered = useMemo(
    () =>
      statusFilter === "all"
        ? searched
        : searched.filter((item) => statusOfRow(item) === statusFilter),
    [searched, statusFilter]
  );

  const filteredAggregated = useMemo(
    () =>
      statusFilter === "all"
        ? searchedAggregated
        : searchedAggregated.filter(
          (row) => statusOfAggregated(row) === statusFilter
        ),
    [searchedAggregated, statusFilter]
  );

  // Summary cards: in All Branches mode, count per-product rather than per-row
  // so a product that's out of stock at every location only counts once.
  const statusCounts = useMemo(() => {
    const counts = { in_stock: 0, low_stock: 0, out_of_stock: 0 };
    if (isAllBranches) {
      for (const row of searchedAggregated) counts[statusOfAggregated(row)] += 1;
    } else {
      for (const item of searched) counts[statusOfRow(item)] += 1;
    }
    return counts;
  }, [isAllBranches, searched, searchedAggregated]);

  const productsTracked = isAllBranches
    ? searchedAggregated.length
    : searched.length;
  // Base units on hand across the visible rows. Always the branch-level rows,
  // since the aggregate is built from exactly the same numbers.
  const totalValue = searched.reduce((sum, i) => sum + i.quantity, 0);

  /** Rows the list is actually rendering — drives the export and the chip. */
  const visibleCount = isAllBranches
    ? filteredAggregated.length
    : filtered.length;

  /** Cards toggle: clicking the active one clears back to All. */
  function toggleStatus(next: StockStatus) {
    setStatusFilter((current) => (current === next ? "all" : next));
  }

  /**
   * Print the visible list. Whatever the cards and search have narrowed the
   * page to is exactly what lands in the report — the export can't disagree
   * with what the user is looking at because it reads the same array.
   */
  function handleExport() {
    const rows: StockReportRow[] = isAllBranches
      ? filteredAggregated.map((row) => ({
        name: row.product_name,
        stockLabel: stockLines(
          row.product_id,
          row.product_unit,
          row.total_quantity
        ).main,
        baseQuantity: row.total_quantity,
        unit: row.product_unit,
        reorderPoint: "",
        status: statusOfAggregated(row),
        branches: `${row.branch_count}`,
      }))
      : filtered.map((item) => ({
        name: item.products?.name ?? "Unknown",
        stockLabel: stockLines(
          item.product_id,
          item.products?.unit ?? "unit",
          item.quantity
        ).main,
        baseQuantity: item.quantity,
        unit: item.products?.unit ?? "units",
        reorderPoint: `${item.reorder_point}`,
        status: statusOfRow(item),
      }));

    printStockReport({
      businessName: orgName ?? "Inventory",
      branchName: isAllBranches ? "All branches" : branch?.name ?? "Branch",
      filter: statusFilter,
      search: search.trim() || undefined,
      rows,
      allBranches: isAllBranches,
    });
  }

  function getStockBadge(qty: number, reorderPoint: number) {
    // Shares stockStatusOf with the cards and the filter, so a row can never
    // show a badge that disagrees with the card it was counted under.
    const status = stockStatusOf(qty, reorderPoint);
    return (
      <Badge variant={stockStatusVariant(status)}>
        {STOCK_STATUS_LABELS[status]}
      </Badge>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Stock</h1>
          <p className="text-sm text-muted-foreground">
            {isAllBranches
              ? "Stock levels across all branches, totals only"
              : `Stock levels at ${branch?.name ?? "current branch"}`}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {!isAllBranches && (
            <Button size="sm" onClick={() => setAdjustOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Adjust stock
            </Button>
          )}
        </div>
      </div>

      {/*
        Summary cards double as the status filter.

        The count and the filter come from one computation, so a card can
        never advertise a number the list below won't produce. "Total units"
        stays a plain stat — it isn't a status, so there is nothing coherent
        for it to filter to, and giving it a pressed state would imply
        otherwise.
      */}
      {inventory && inventory.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
          <StatCard
            icon={Package}
            iconClass="text-muted-foreground"
            value={productsTracked}
            label="Products tracked"
            active={statusFilter === "all"}
            onClick={() => setStatusFilter("all")}
          />
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-center gap-3">
                <Warehouse className="h-5 w-5 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="truncate text-xl font-bold sm:text-2xl">{totalValue}</p>
                  <p className="text-xs text-muted-foreground">Total units</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <StatCard
            icon={CheckCircle2}
            iconClass="text-success"
            value={statusCounts.in_stock}
            label="In stock"
            active={statusFilter === "in_stock"}
            onClick={() => toggleStatus("in_stock")}
          />
          <StatCard
            icon={AlertTriangle}
            iconClass="text-warning"
            value={statusCounts.low_stock}
            label="Low stock"
            active={statusFilter === "low_stock"}
            onClick={() => toggleStatus("low_stock")}
          />
          <StatCard
            icon={XCircle}
            iconClass="text-destructive"
            value={statusCounts.out_of_stock}
            label="Out of stock"
            active={statusFilter === "out_of_stock"}
            onClick={() => toggleStatus("out_of_stock")}
          />
        </div>
      )}

      {/* Search + export. Stacks on mobile so neither control is cramped. */}
      {inventory && inventory.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by product name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>
          <Button
            variant="outline"
            onClick={handleExport}
            disabled={visibleCount === 0}
            className="shrink-0"
          >
            <FileDown className="mr-2 h-4 w-4" />
            Export PDF
          </Button>
        </div>
      )}

      {/*
        A second, redundant readout of the active filter — the cards already
        show it. Worth the duplication: on a long list the cards scroll out of
        sight, and "why am I only seeing 3 products" needs an answer that is
        next to the products.
      */}
      {inventory && inventory.length > 0 && statusFilter !== "all" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Showing</span>
          <Badge variant="secondary" className="gap-1.5">
            {STOCK_STATUS_LABELS[statusFilter]}
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className="rounded-full hover:text-foreground"
              aria-label="Clear stock status filter"
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
          <span className="text-muted-foreground">
            {visibleCount} product{visibleCount === 1 ? "" : "s"}
          </span>
        </div>
      )}

      {/* Inventory list */}
      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <div className="text-center text-sm text-destructive py-8">
          Failed to load inventory: {error.message}
        </div>
      ) : !inventory || inventory.length === 0 ? (
        <EmptyState
          icon={<Warehouse />}
          title="No inventory tracked yet"
          description="Add stock, or receive goods through a purchase order, to start tracking inventory."
          actions={
            <>
              <Button onClick={() => setAdjustOpen(true)}>
                <Plus className="mr-2 h-4 w-4" /> Add stock
              </Button>
              <Button variant="outline" asChild>
                <Link href="/inventory/purchase-orders">
                  <ClipboardList className="mr-2 h-4 w-4" /> Create purchase order
                </Link>
              </Button>
            </>
          }
        />
      ) : isAllBranches ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2 rounded-md border border-input bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span>
              Aggregated across {(branch ? 0 : aggregated.length > 0 ? aggregated.reduce((m, r) => Math.max(m, r.branch_count), 0) : 0)} branches.
              Switch to a specific branch to manage stock levels.
            </span>
          </div>

          {filteredAggregated.map((row) => {
            const variant = row.total_quantity <= 0
              ? "destructive" as const
              : row.low_stock_branches > 0
                ? "warning" as const
                : "success" as const;
            const label = row.total_quantity <= 0
              ? "Out of stock"
              : row.low_stock_branches > 0
                ? `Low at ${row.low_stock_branches} branch${row.low_stock_branches === 1 ? "" : "es"}`
                : "In stock";

            return (
              <Card key={row.product_id} className="transition-colors hover:bg-accent/40">
                <CardContent className="flex items-center justify-between gap-2 p-3 sm:gap-0 sm:p-4">
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary sm:flex">
                      <Package className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">
                        {row.product_name}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
                        <span className="text-xs text-muted-foreground">
                          {row.branch_count} branch{row.branch_count === 1 ? "" : "es"}
                        </span>
                        {/* Phones: the status sits under the name so the
                            right column only has to hold the count. */}
                        <Badge variant={variant} className="sm:hidden">{label}</Badge>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                    <div className="text-right">
                      {(() => {
                        const { main, detail } = stockLines(
                          row.product_id,
                          row.product_unit,
                          row.total_quantity
                        );
                        return (
                          <>
                            <p className="text-base font-bold text-foreground sm:text-lg">
                              {main}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {detail ?? row.product_unit}
                            </p>
                          </>
                        );
                      })()}
                    </div>
                    <Badge variant={variant} className="hidden sm:inline-flex">{label}</Badge>
                  </div>
                </CardContent>
              </Card>
            );
          })}
          {filteredAggregated.length === 0 && (
            <NoMatches
              statusFilter={statusFilter}
              search={search}
              onClearStatus={() => setStatusFilter("all")}
              onClearSearch={() => setSearch("")}
            />
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {(filtered ?? []).map((item) => (
            <Card key={item.id} className="transition-colors hover:bg-accent/40">
              <CardContent className="flex items-center justify-between gap-2 p-3 sm:gap-0 sm:p-4">
                <div className="flex items-center gap-4 min-w-0 flex-1">
                  <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary sm:flex">
                    <Package className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {item.products?.name ?? "Unknown"}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
                      <span className="text-xs text-muted-foreground">
                        Reorder at: {item.reorder_point}
                      </span>
                      {item.reorder_qty > 0 && (
                        <span className="text-xs text-muted-foreground">
                          Reorder qty: {item.reorder_qty}
                        </span>
                      )}
                      {/* Phones: the status sits under the name so the
                          right column only has to hold the count. */}
                      <span className="sm:hidden">
                        {getStockBadge(item.quantity, item.reorder_point)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 sm:gap-3 shrink-0">
                  <div className="text-right">
                    {(() => {
                      const { main, detail } = stockLines(
                        item.product_id,
                        item.products?.unit ?? "unit",
                        item.quantity
                      );
                      return (
                        <>
                          <p className="text-base font-bold text-foreground sm:text-lg">
                            {main}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {detail ?? item.products?.unit ?? "units"}
                          </p>
                        </>
                      );
                    })()}
                  </div>
                  <span className="hidden sm:inline-flex">
                    {getStockBadge(item.quantity, item.reorder_point)}
                  </span>

                  {/* Actions dropdown */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label="Stock actions" className="h-10 w-10 sm:h-8 sm:w-8">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem onClick={() => setEditingItem(item)}>
                        <Bell className="mr-2 h-4 w-4" />
                        Low-stock alerts
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => {
                          setAdjustProductId(item.product_id);
                          setAdjustOpen(true);
                        }}
                      >
                        <PackagePlus className="mr-2 h-4 w-4" />
                        Stock Adjustment
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() =>
                          setHistoryProduct({
                            id: item.product_id,
                            name: item.products?.name ?? "Product",
                          })
                        }
                      >
                        <History className="mr-2 h-4 w-4" />
                        View History
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() => {
                          if (confirm(`Stop tracking stock for "${item.products?.name}"? This removes the inventory record but not the product.`)) {
                            const name = item.products?.name ?? "Product";
                            deleteInventory.mutate(item.id, {
                              onSuccess: () =>
                                toast.success("Removed from tracking", { description: name }),
                              onError: (err) =>
                                toast.error("Couldn't remove from tracking", {
                                  description: err.message,
                                }),
                            });
                          }
                        }}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Remove from Tracking
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </CardContent>
            </Card>
          ))}
          {filtered.length === 0 && (
            <NoMatches
              statusFilter={statusFilter}
              search={search}
              onClearStatus={() => setStatusFilter("all")}
              onClearSearch={() => setSearch("")}
            />
          )}
        </div>
      )}

      {/* Dialogs */}
      <StockAdjustmentDialog
        open={adjustOpen}
        onOpenChange={(o) => {
          setAdjustOpen(o);
          if (!o) setAdjustProductId(undefined);
        }}
        preselectedProductId={adjustProductId}
      />

      <LowStockAlertsDialog
        open={!!editingItem}
        onOpenChange={(o) => { if (!o) setEditingItem(null); }}
        item={editingItem}
      />

      {historyProduct && (
        <StockHistoryDialog
          open={!!historyProduct}
          onOpenChange={() => setHistoryProduct(null)}
          productId={historyProduct.id}
          productName={historyProduct.name}
        />
      )}
    </div>
  );
}

/**
 * A summary card that is also a filter button.
 *
 * Rendered as a real <button> with aria-pressed rather than a Card with an
 * onClick, so keyboard and screen-reader users get the toggle semantics the
 * mouse already implies. The active state is carried by border, ring AND a
 * tinted background — colour alone would leave the current filter invisible
 * to anyone who can't distinguish it.
 */
function StatCard({
  icon: Icon,
  iconClass,
  value,
  label,
  active,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  iconClass: string;
  value: number;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-lg border bg-card text-left transition-colors",
        "hover:border-primary/60",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        active
          ? "border-primary bg-accent ring-1 ring-primary"
          : "border-border"
      )}
    >
      <div className="flex items-center gap-3 p-4 sm:p-6 sm:pt-6">
        <Icon className={cn("h-5 w-5 shrink-0", iconClass)} />
        <div className="min-w-0">
          <p className="truncate type-label text-muted-foreground">{label}</p>
          <p className="mt-1 text-xl font-semibold leading-tight tracking-tight sm:text-2xl">{value}</p>
        </div>
      </div>
    </button>
  );
}

/**
 * Empty state for a list that has rows but none matching the current
 * narrowing. It names BOTH narrowings and offers to undo whichever are on:
 * a filter left active from earlier is the usual reason a shop thinks its
 * inventory has vanished.
 */
function NoMatches({
  statusFilter,
  search,
  onClearStatus,
  onClearSearch,
}: {
  statusFilter: StockStatusFilter;
  search: string;
  onClearStatus: () => void;
  onClearSearch: () => void;
}) {
  const status =
    statusFilter !== "all"
      ? STOCK_STATUS_LABELS[statusFilter].toLowerCase()
      : null;

  return (
    <EmptyState
      icon={<Search />}
      title="No products to show"
      description={
        status && search
          ? `Nothing matching “${search}” is ${status}.`
          : status
            ? `No products are ${status} right now.`
            : `No products match “${search}”.`
      }
      actions={
        <>
          {status && (
            <Button variant="outline" size="sm" onClick={onClearStatus}>
              Show all statuses
            </Button>
          )}
          {search && (
            <Button variant="outline" size="sm" onClick={onClearSearch}>
              Clear search
            </Button>
          )}
        </>
      }
    />
  );
}
