"use client";

import { useMemo, useState } from "react";
import { PackageSearch, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { ExportCsvButton } from "@/components/reports/export-csv-button";
import type { DateRange } from "@/components/reports/date-range-picker";
import type { StockSummaryRow } from "@/hooks/use-stock-movement";
import { money } from "@/lib/reports/money";
import { toCsv } from "@/lib/utils/csv";
import { cn } from "@/lib/utils/cn";
import { FilterSelect, Move, qty, TableCard, Td, Th } from "./shared";
import type { Filters, Option } from "./stock-movement-client";

type Show = "moved" | "all" | "issues";

/**
 * One line per product: what it started the period with, what came in, what
 * went out and why, and what it ended with. Opening + every column = closing.
 */
export function ProductsTab({
  range,
  rows,
  categories,
  filters,
  setFilters,
  onOpenProduct,
}: {
  range: DateRange;
  rows: StockSummaryRow[];
  categories: Option[];
  filters: Filters;
  setFilters: (f: (prev: Filters) => Filters) => void;
  onOpenProduct: (productId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("moved");

  const list = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return rows
      .filter((r) => !filters.categoryId || r.category_id === filters.categoryId)
      .filter((r) => words.every((w) => r.product_name.toLowerCase().includes(w)))
      .filter((r) =>
        show === "all"
          ? true
          : show === "issues"
            ? r.lost > 0 || r.unrecorded !== 0 || r.found > 0
            : r.movements > 0
      )
      .sort((a, b) => b.sold - a.sold || a.product_name.localeCompare(b.product_name));
  }, [rows, filters.categoryId, search, show]);

  const sum = useMemo(
    () =>
      list.reduce(
        (t, r) => ({
          opening: t.opening + r.opening,
          received: t.received + r.received,
          sold: t.sold + r.sold,
          returned: t.returned + r.returned,
          lost: t.lost + r.lost,
          other: t.other + r.found + r.transfers + r.other,
          unrecorded: t.unrecorded + r.unrecorded,
          closing: t.closing + r.closing,
          value: t.value + r.sales_value,
        }),
        { opening: 0, received: 0, sold: 0, returned: 0, lost: 0, other: 0, unrecorded: 0, closing: 0, value: 0 }
      ),
    [list]
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_200px_200px]">
        <div className="min-w-0 space-y-1">
          <p className="type-label text-muted-foreground">Product</p>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products"
              className="h-9 pl-8"
            />
          </div>
        </div>
        <FilterSelect
          label="Category"
          allLabel="All categories"
          value={filters.categoryId}
          options={categories}
          onChange={(categoryId) => setFilters((f) => ({ ...f, categoryId }))}
        />
        <FilterSelect
          label="Show"
          allLabel="Every product"
          value={show === "all" ? null : show}
          options={[
            { id: "moved", label: "Products that moved" },
            { id: "issues", label: "Losses and unexplained changes" },
          ]}
          onChange={(v) => setShow((v as Show | null) ?? "all")}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Opening stock, plus what came in, minus what went out, gives closing stock. Tap a product to see it day by
          day.
        </p>
        <ExportCsvButton
          filename={`stock-movement-${range.from}-to-${range.to}.csv`}
          disabled={list.length === 0}
          getCsv={() =>
            toCsv(
              list.map((r) => ({
                product: r.product_name,
                category: r.category_name ?? "",
                opening: r.opening,
                received: r.received,
                sold: r.sold,
                returned: r.returned,
                lost: r.lost,
                found: r.found,
                transfers: r.transfers,
                other: r.other,
                unrecorded: r.unrecorded,
                closing: r.closing,
                stock_now: r.stock_now,
                sales_value: r.sales_value.toFixed(2),
              })),
              [
                { key: "product", header: "Product" },
                { key: "category", header: "Category" },
                { key: "opening", header: "Opening stock" },
                { key: "received", header: "Received" },
                { key: "sold", header: "Sold" },
                { key: "returned", header: "Returned" },
                { key: "lost", header: "Lost (damage, theft, short counts)" },
                { key: "found", header: "Found (counts and till)" },
                { key: "transfers", header: "Transfers and production" },
                { key: "other", header: "Other changes" },
                { key: "unrecorded", header: "Changed with no record" },
                { key: "closing", header: "Closing stock" },
                { key: "stock_now", header: "Stock now" },
                { key: "sales_value", header: "Sales value" },
              ]
            )
          }
        />
      </div>

      {list.length === 0 ? (
        <EmptyState
          icon={<PackageSearch />}
          title="No products to show"
          description={show === "moved" ? "Nothing moved in this period. Try a longer date range." : "Try another filter."}
        />
      ) : (
        <TableCard
          minWidth={900}
          head={
            <tr>
              <Th>Product</Th>
              <Th right>Opening</Th>
              <Th right>Received</Th>
              <Th right>Sold</Th>
              <Th right>Returned</Th>
              <Th right>Lost</Th>
              <Th right>Other</Th>
              <Th right>No record</Th>
              <Th right>Closing</Th>
              <Th right>Sales</Th>
            </tr>
          }
        >
          {list.slice(0, 300).map((r) => {
            const other = r.found + r.transfers + r.other;
            return (
              <tr
                key={r.product_id}
                onClick={() => onOpenProduct(r.product_id)}
                className={cn(
                  "cursor-pointer transition-colors hover:bg-accent/40",
                  r.unrecorded !== 0 && "bg-danger-subtle/40"
                )}
              >
                <Td className="max-w-[240px]">
                  <span className="block truncate font-medium">{r.product_name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {r.category_name ?? "No category"}
                    {!r.is_active && " · removed"}
                  </span>
                </Td>
                <Td right>{qty(r.opening)}</Td>
                <Td right><Move n={r.received} signed /></Td>
                <Td right><Move n={-r.sold} /></Td>
                <Td right><Move n={r.returned} signed /></Td>
                <Td right><Move n={-r.lost} bad /></Td>
                <Td right><Move n={other} signed /></Td>
                <Td right><Move n={r.unrecorded} bad signed /></Td>
                <Td right className="font-semibold">{qty(r.closing)}</Td>
                <Td right>{r.sales_value ? money(r.sales_value) : <span className="text-muted-foreground/50">–</span>}</Td>
              </tr>
            );
          })}
          <tr className="bg-secondary/40 font-semibold">
            <Td>Total ({list.length} {list.length === 1 ? "product" : "products"})</Td>
            <Td right>{qty(sum.opening)}</Td>
            <Td right><Move n={sum.received} signed /></Td>
            <Td right><Move n={-sum.sold} /></Td>
            <Td right><Move n={sum.returned} signed /></Td>
            <Td right><Move n={-sum.lost} bad /></Td>
            <Td right><Move n={sum.other} signed /></Td>
            <Td right><Move n={sum.unrecorded} bad signed /></Td>
            <Td right>{qty(sum.closing)}</Td>
            <Td right>{money(sum.value)}</Td>
          </tr>
        </TableCard>
      )}
      {list.length > 300 && (
        <p className="text-center text-xs text-muted-foreground">
          Showing the 300 best-selling of {list.length}. Search, filter or export CSV for the rest.
        </p>
      )}
    </div>
  );
}
