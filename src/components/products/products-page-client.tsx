"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Loader2,
  Package,
  Tags,
  Info,
  FileUp,
  Archive,
  RotateCcw,
  X,
  MoreHorizontal,
} from "lucide-react";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useProducts,
  useDeleteProduct,
  useRestoreProduct,
  type ProductWithCategory,
} from "@/hooks/use-products";
import { useCategories } from "@/hooks/use-categories";
import { useInventory } from "@/hooks/use-inventory";
import { ProductFormDialog } from "@/components/products/product-form-dialog";
import { DeleteProductDialog } from "@/components/products/delete-product-dialog";
import { ImportProductsDialog } from "@/components/products/import-products-dialog";
import { PRODUCT_COLORS } from "@/components/products/representation-picker";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/toast";
import { downloadCsv, toCsv } from "@/lib/utils/csv";
import { ExportReportButton } from "@/components/reports/export-report-button";
import { useSupabase } from "@/hooks/use-supabase";
import { fetchSoldLines, productsReportDocument } from "@/lib/products/report";
import { rangeLabel } from "@/lib/reports/export/types";
import {
  hasCritical,
  issueCounts,
  ISSUES,
  productIssues,
  type IssueKey,
  type ProductIssue,
} from "@/lib/products/completeness";
import { FixRecordsDialog, IssueBadges, ProductHealthPanel } from "@/components/products/product-health";
import type { ProductDisplayShape } from "@/types/database";

export function ProductsPageClient() {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingProduct, setEditingProduct] =
    useState<ProductWithCategory | null>(null);
  // Archived products keep every historical record but are out of the
  // catalogue, inventory, and new sales. This toggle is the way back to them.
  const [showArchived, setShowArchived] = useState(false);
  // Narrow the list to products with incomplete details: one kind
  // ("no_cost"), any kind ("any"), or none. Links from Financial health
  // (?cost=missing) and elsewhere (?issue=no_price) arrive pre-filtered.
  const searchParams = useSearchParams();
  const [issueFilter, setIssueFilter] = useState<IssueKey | "any" | null>(() => {
    if (searchParams.get("cost") === "missing") return "no_cost";
    const k = searchParams.get("issue");
    return k === "any" || (k && k in ISSUES) ? (k as IssueKey | "any") : null;
  });
  const [fixOpen, setFixOpen] = useState(false);
  const [deletingProduct, setDeletingProduct] =
    useState<ProductWithCategory | null>(null);

  const currentBranch = useAuthStore((s) => s.currentBranch);

  // No debounce: filtering is local now, so there is nothing to wait for.
  //
  // What stood here was a `useMemo` scheduling a `setTimeout` and returning a
  // clearing function — but `useMemo` is not `useEffect`, so that function was
  // never called. Every keystroke queued a timer that nothing cancelled, each
  // one firing a `setState` 300ms later, from a side effect running during
  // render. That is the other half of why the results felt erratic: the list
  // settled on whichever timer happened to land last.
  const { data: categories } = useCategories();
  const { data: products, isLoading, error } = useProducts({
    search,
    category_id: categoryFilter === "all" ? undefined : categoryFilter,
    is_active: showArchived ? false : undefined,
  });
  const deleteProduct = useDeleteProduct();
  const restoreProduct = useRestoreProduct();

  // Stock on hand at this branch, in base units, summed across variants.
  // Stock Value and Sales Value are worked out from it live rather than
  // stored, so they are never stale after a sale or a delivery.
  const { data: inventory } = useInventory();
  const supabase = useSupabase();
  const stockOnHand = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of inventory ?? []) {
      map.set(row.product_id, (map.get(row.product_id) ?? 0) + Number(row.quantity));
    }
    return map;
  }, [inventory]);

  // Reorder levels too, so a tracked product with no low-stock alert is
  // flagged. Summed across variants like the quantity.
  const stockRecord = useMemo(() => {
    const map = new Map<string, { quantity: number; reorderPoint: number }>();
    for (const row of inventory ?? []) {
      const r = map.get(row.product_id) ?? { quantity: 0, reorderPoint: 0 };
      r.quantity += Number(row.quantity);
      r.reorderPoint += Number(row.reorder_point ?? 0);
      map.set(row.product_id, r);
    }
    return map;
  }, [inventory]);

  // What each product is missing (see lib/products/completeness.ts).
  const issuesById = useMemo(() => {
    const map = new Map<string, ProductIssue[]>();
    if (showArchived) return map;
    for (const p of products ?? []) {
      map.set(p.id, productIssues(p, inventory ? stockRecord.get(p.id) : undefined));
    }
    return map;
  }, [products, inventory, stockRecord, showArchived]);
  const health = useMemo(() => issueCounts([...issuesById.values()]), [issuesById]);
  const incompleteItems = useMemo(
    () =>
      (products ?? [])
        .map((p) => ({ product: p, issues: issuesById.get(p.id) ?? [] }))
        .filter((x) => x.issues.length > 0)
        .filter((x) => !issueFilter || issueFilter === "any" || x.issues.some((i) => i.key === issueFilter))
        // Money problems first.
        .sort((a, b) => Number(hasCritical(b.issues)) - Number(hasCritical(a.issues))),
    [products, issuesById, issueFilter]
  );

  const valueOf = (product: ProductWithCategory) => {
    if (!product.track_inventory || !inventory) return null;
    // Negative stock is a recording gap, not negative worth.
    const qty = Math.max(0, stockOnHand.get(product.id) ?? 0);
    return {
      stock: qty * Number(product.cost_price ?? 0),
      sales: qty * Number(product.base_price ?? 0),
    };
  };

  const totals = useMemo(() => {
    if (!products || !inventory || showArchived) return null;
    let stock = 0;
    let sales = 0;
    // In stock but no cost price: left out of Stock value, and said so.
    let noCost = 0;
    let negative = 0;
    for (const p of products) {
      if (!p.track_inventory) continue;
      if ((stockOnHand.get(p.id) ?? 0) < 0) negative += 1;
      const qty = Math.max(0, stockOnHand.get(p.id) ?? 0);
      if (qty > 0 && !(Number(p.cost_price) > 0)) noCost += 1;
      stock += qty * Number(p.cost_price ?? 0);
      sales += qty * Number(p.base_price ?? 0);
    }
    return { stock, sales, noCost, negative };
  }, [products, inventory, stockOnHand, showArchived]);

  /**
   * Export the *currently filtered* product list as CSV. Columns mirror the
   * import template so users can: edit prices in Excel, save as CSV, then
   * re-import — importProductsAction matches rows by name, which makes the
   * round-trip an upsert rather than a duplicate.
   */
  function handleExport() {
    if (!products || products.length === 0) return;
    type ExportRow = Record<string, string | number | boolean>;
    const rows: ExportRow[] = products.map((p) => ({
      name: p.name,
      category: p.categories?.name ?? "",
      base_price: p.base_price,
      cost_price: p.cost_price ?? 0,
      tax_rate: p.tax_rate ?? 0,
      unit: p.unit,
      track_inventory: p.track_inventory,
    }));
    const csv = toCsv<ExportRow>(rows, [
      { key: "name", header: "name" },
      { key: "category", header: "category" },
      { key: "base_price", header: "base_price" },
      { key: "cost_price", header: "cost_price" },
      { key: "tax_rate", header: "tax_rate" },
      { key: "unit", header: "unit" },
      { key: "track_inventory", header: "track_inventory" },
    ]);
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(`products-${today}.csv`, csv);
  }

  function handleEdit(product: ProductWithCategory) {
    setEditingProduct(product);
    setDialogOpen(true);
  }

  function handleAdd() {
    setEditingProduct(null);
    setDialogOpen(true);
  }

  function formatCurrency(amount: number) {
    return `GH₵ ${amount.toFixed(2)}`;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Products</h1>
          <p className="text-sm text-muted-foreground">
            Manage your product catalogue
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {/* Phones: secondary actions fold into one menu so the primary
              action isn't lost in a wrapped row of buttons. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-10 sm:hidden">
                <MoreHorizontal className="mr-2 h-4 w-4" />
                More
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuItem asChild>
                <Link href="/products/categories">
                  <Tags className="mr-2 h-4 w-4" />
                  Categories
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                <FileUp className="mr-2 h-4 w-4" />
                Import CSV
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" className="hidden sm:inline-flex" asChild>
            <Link href="/products/categories">
              <Tags className="mr-2 h-4 w-4" />
              Categories
            </Link>
          </Button>
          <Button variant="outline" size="sm" className="hidden sm:inline-flex" onClick={() => setImportOpen(true)}>
            <FileUp className="mr-2 h-4 w-4" />
            Import CSV
          </Button>
          <ExportReportButton
            what="products"
            disabled={!products || products.length === 0}
            build={async (period) => {
              if (!products?.length) return null;
              const { lines, truncated } = await fetchSoldLines(supabase, {
                branchId: currentBranch?.id ?? null,
                from: period?.from,
                to: period?.to,
              });
              const stock = new Map<string, { quantity: number; reorderPoint: number }>();
              for (const row of inventory ?? []) {
                const s = stock.get(row.product_id) ?? { quantity: 0, reorderPoint: 0 };
                s.quantity += Number(row.quantity);
                s.reorderPoint += Number(row.reorder_point ?? 0);
                stock.set(row.product_id, s);
              }
              const days =
                period?.from && period.to
                  ? Math.round(
                      (new Date(`${period.to}T12:00:00`).getTime() -
                        new Date(`${period.from}T12:00:00`).getTime()) /
                        86_400_000
                    ) + 1
                  : null;
              const label = period?.label ?? "All time";
              return {
                doc: productsReportDocument(products, stock, lines, { periodDays: days, periodLabel: label }),
                period: `Sales: ${period?.from ? rangeLabel(period.from, period.to) : "all time"} · Stock: today`,
                filters: [
                  categoryFilter !== "all"
                    ? `Category: ${categories?.find((c) => c.id === categoryFilter)?.name ?? "one category"}`
                    : null,
                  showArchived ? "Archived products" : null,
                  search ? `Search: "${search}"` : null,
                ].filter((x): x is string => Boolean(x)),
                from: period?.from,
                to: period?.to,
                summary: `${products.length.toLocaleString()} products included.`,
                warning: truncated
                  ? "The period has more sales lines than one report can hold, so sales figures may be short. Pick a shorter period."
                  : undefined,
              };
            }}
            extras={[
              {
                label: "CSV for re-import",
                description: "Same columns as the import template, to edit prices and upload again",
                onSelect: handleExport,
              },
            ]}
          />
          <Button size="sm" className="h-10 flex-1 sm:h-9 sm:flex-none" onClick={handleAdd}>
            <Plus className="mr-2 h-4 w-4" />
            Add Product
          </Button>
        </div>
      </div>

      {/* Catalogue is org-scoped — call this out so users in single-branch
          mode aren't confused by seeing the same product list everywhere. */}
      {currentBranch && (
        <div className="flex items-start gap-2 rounded-md border border-input bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            The product catalogue is shared across every branch. To see
            stock levels at <span className="font-medium text-foreground">{currentBranch.name}</span>,
            open <Link href="/inventory" className="underline">Inventory</Link>.
          </span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by name or category..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10 pr-9"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full sm:w-48">
            <SelectValue placeholder="All categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories?.map((cat) => (
              <SelectItem key={cat.id} value={cat.id}>
                {cat.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Active / Archived switch. A view filter, so it sits with the other
            filters rather than in the actions row — and it is a labelled pair
            rather than one toggle, so "Archived" is visible as somewhere you
            can go before you know it exists. Same pill treatment as the state
            filters on the admin Organisations list. */}
        <div className="flex shrink-0 gap-1" role="group" aria-label="Product status">
          {([false, true] as const).map((archived) => {
            const isOn = showArchived === archived;
            return (
              <button
                key={String(archived)}
                type="button"
                onClick={() => setShowArchived(archived)}
                aria-pressed={isOn}
                className={cn(
                  // h-10 to sit level with the search input and category
                  // select this row shares.
                  "inline-flex h-10 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors",
                  isOn
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-accent"
                )}
              >
                {archived ? <Archive className="h-3.5 w-3.5" /> : null}
                {archived ? "Archived" : "Active"}
              </button>
            );
          })}
        </div>
      </div>

      {/* Incomplete product details: what's missing, how many, and a way
          to fix them. Money-affecting gaps are amber; the rest are quiet. */}
      {!showArchived && products && (
        <ProductHealthPanel
          total={products.length}
          counts={health.byKey}
          incomplete={health.products}
          critical={health.critical}
          active={issueFilter}
          onSelect={setIssueFilter}
          onFix={() => setFixOpen(true)}
        />
      )}

      {/* Count + a word on what archived means, since this view is reached
          rarely and its rows behave differently from the active list. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {products ? (
          <p className="text-xs text-muted-foreground">
            {products.length} {showArchived ? "archived " : ""}product
            {products.length !== 1 ? "s" : ""}
          </p>
        ) : null}
        {totals ? (
          <p className="text-xs text-muted-foreground">
            · Stock value{" "}
            <span className="font-medium text-foreground">
              {formatCurrency(totals.stock)}
            </span>
            {totals.noCost > 0
              ? ` (leaves out ${totals.noCost} ${totals.noCost === 1 ? "product" : "products"} in stock with no cost price)`
              : ""}
            {totals.negative > 0
              ? ` (${totals.negative} with stock below zero counted as none)`
              : ""}{" "}
            · Sales value{" "}
            <span className="font-medium text-foreground">
              {formatCurrency(totals.sales)}
            </span>
          </p>
        ) : null}
        {showArchived ? (
          <p className="text-xs text-muted-foreground">
            · Hidden from the catalogue, inventory, and new sales. History is
            kept. Restore any of them to bring them back.
          </p>
        ) : null}
      </div>

      {/* Product list */}
      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <Card>
          <CardContent className="py-8">
            <div className="text-center text-sm text-destructive">
              Failed to load products: {error.message}
            </div>
          </CardContent>
        </Card>
      ) : !products || products.length === 0 ? (
        <EmptyState
          icon={
            !showArchived && (search || categoryFilter !== "all") ? (
              <Search />
            ) : (
              <Package />
            )
          }
          title={
            showArchived
              ? "No archived products"
              : search || categoryFilter !== "all"
                ? "No products found"
                : "No products yet"
          }
          description={
            showArchived
              ? "Products with sales or stock history land here when removed, so their records stay intact."
              : search || categoryFilter !== "all"
                ? "Try adjusting your search or filter."
                : "Add your first product to start building your catalogue."
          }
          actions={
            !showArchived && !search && categoryFilter === "all" ? (
              <Button onClick={handleAdd}>
                <Plus className="mr-2 h-4 w-4" />
                Add product
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {(showArchived
            ? products
            : products.filter((p) => {
                if (!issueFilter) return true;
                const issues = issuesById.get(p.id) ?? [];
                return issueFilter === "any" ? issues.length > 0 : issues.some((i) => i.key === issueFilter);
              })
          ).map((product) => (
            <ProductRow
              key={product.id}
              product={product}
              isArchived={showArchived}
              value={showArchived ? null : valueOf(product)}
              issues={issuesById.get(product.id) ?? []}
              onEdit={() => handleEdit(product)}
              onDelete={() => setDeletingProduct(product)}
              onRestore={() =>
                restoreProduct.mutate(product.id, {
                  onSuccess: () =>
                    toast.success("Product restored", {
                      description: product.name,
                    }),
                  onError: (err) =>
                    toast.error("Couldn't restore the product", {
                      description: err.message,
                    }),
                })
              }
              isBusy={
                (deleteProduct.isPending &&
                  deleteProduct.variables === product.id) ||
                (restoreProduct.isPending &&
                  restoreProduct.variables === product.id)
              }
              formatCurrency={formatCurrency}
            />
          ))}
        </div>
      )}

      <FixRecordsDialog
        open={fixOpen}
        onOpenChange={setFixOpen}
        items={incompleteItems}
        categories={categories ?? []}
        onOpenProduct={(p) => {
          setFixOpen(false);
          handleEdit(p);
        }}
      />

      {/* Product Form Dialog */}
      <ProductFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        product={editingProduct}
      />

      {/* Remove — archives or permanently deletes depending on history. */}
      <DeleteProductDialog
        product={deletingProduct}
        onOpenChange={(open) => {
          if (!open) setDeletingProduct(null);
        }}
        isDeleting={deleteProduct.isPending}
        onConfirm={() => {
          if (!deletingProduct) return;
          const name = deletingProduct.name;
          deleteProduct.mutate(deletingProduct.id, {
            onSuccess: (outcome) => {
              if (outcome.mode === "deleted") {
                toast.success("Product deleted", { description: name });
              } else {
                toast.success("Product archived", {
                  description:
                    outcome.stockCleared !== 0
                      ? `${name} — ${outcome.stockCleared} unit${
                          outcome.stockCleared === 1 ? "" : "s"
                        } of stock cleared and logged. Restore it from Archived.`
                      : `${name} — restore it any time from Archived.`,
                });
              }
            },
            onError: (err) =>
              toast.error("Couldn't remove the product", {
                description: err.message,
              }),
            onSettled: () => setDeletingProduct(null),
          });
        }}
      />

      {/* Bulk import */}
      <ImportProductsDialog open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}

function ProductRow({
  product,
  isArchived,
  value,
  onEdit,
  onDelete,
  onRestore,
  isBusy,
  formatCurrency,
  issues,
}: {
  issues: ProductIssue[];
  product: ProductWithCategory;
  isArchived: boolean;
  /** Live value of the stock on hand; null when stock isn't tracked. */
  value: { stock: number; sales: number } | null;
  onEdit: () => void;
  onDelete: () => void;
  onRestore: () => void;
  isBusy: boolean;
  formatCurrency: (n: number) => string;
}) {
  return (
    <Card className="transition-colors hover:bg-accent/40">
      <CardContent className="flex items-center justify-between p-3 sm:p-4">
        <Link
          href={`/products/${product.id}`}
          className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 cursor-pointer"
        >
          {/* Product representation — image, color+shape, or fallback */}
          <ProductThumbnail product={product} />

          {/* Product info */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-foreground truncate">
                {product.name}
              </p>
              <IssueBadges issues={issues} />
              {product.is_favorite && (
                <Badge variant="default" className="shrink-0 text-[10px] py-0">
                  Fav
                </Badge>
              )}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 mt-0.5">
              {/* Price sits in the meta line on phones; the right-hand
                  price column only shows from sm up. */}
              {Number(product.base_price) > 0 && (
                <span className="text-xs font-semibold text-foreground sm:hidden">
                  {formatCurrency(product.base_price)}
                </span>
              )}
              {product.categories?.name && (
                <Badge variant="outline" className="max-w-full truncate text-[10px] py-0">
                  {product.categories.name}
                </Badge>
              )}
              <span className="text-xs text-muted-foreground">
                {product.unit}
              </span>
            </div>
          </div>

          {/* Stock Value (on hand × cost) and Sales Value (on hand × price) */}
          {value && (
            <div className="hidden shrink-0 gap-6 text-right md:flex">
              <div>
                <p className="text-xs text-muted-foreground">Stock value</p>
                <p className="text-sm font-medium text-foreground">
                  {formatCurrency(value.stock)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Sales value</p>
                <p className="text-sm font-medium text-foreground">
                  {formatCurrency(value.sales)}
                </p>
              </div>
            </div>
          )}

          {/* Price */}
          <div className="text-right shrink-0 hidden sm:block">
            <p className="text-sm font-semibold text-foreground">
              {formatCurrency(product.base_price)}
            </p>
            {product.cost_price > 0 && (
              <p className="text-xs text-muted-foreground">
                Cost: {formatCurrency(product.cost_price)}
              </p>
            )}
          </div>
        </Link>

        {/* Actions — archived rows offer restore instead of edit/remove. */}
        <div className="flex items-center gap-1 ml-2 sm:ml-3 shrink-0">
          {isArchived ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={onRestore}
              disabled={isBusy}
              className="h-10 sm:h-8"
            >
              {isBusy ? (
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="mr-1 h-3.5 w-3.5" />
              )}
              Restore
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={onEdit}
                aria-label="Edit product"
                className="h-10 w-10 sm:h-8 sm:w-8"
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onDelete}
                disabled={isBusy}
                aria-label="Remove product"
                className="h-10 w-10 sm:h-8 sm:w-8 text-destructive hover:text-destructive"
              >
                {isBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function ProductThumbnail({ product }: { product: ProductWithCategory }) {
  if (product.image_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={product.image_url}
        alt={product.name}
        className="h-12 w-12 shrink-0 rounded-lg object-cover bg-muted"
      />
    );
  }

  const shape = product.display_shape as ProductDisplayShape | null;
  if (shape) {
    return (
      <div
        className={cn("h-12 w-12 shrink-0", shapeOf(shape))}
        style={{
          backgroundColor: product.display_color ?? PRODUCT_COLORS[0],
        }}
      />
    );
  }

  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-secondary">
      <Package className="h-5 w-5 text-muted-foreground" />
    </div>
  );
}

function shapeOf(shape: ProductDisplayShape): string {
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
