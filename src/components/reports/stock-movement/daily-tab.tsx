"use client";

import { useMemo } from "react";
import { List, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ExportCsvButton } from "@/components/reports/export-csv-button";
import type { DateRange } from "@/components/reports/date-range-picker";
import { useStockDaily } from "@/hooks/use-stock-movement";
import { money } from "@/lib/reports/money";
import { toCsv } from "@/lib/utils/csv";
import { cn } from "@/lib/utils/cn";
import { dayLabel, FilterSelect, Move, qty, TableCard, Td, Th } from "./shared";
import type { Filters, Option } from "./stock-movement-client";

/**
 * Each day's opening stock, what moved, and closing stock, for the whole
 * shop, a category or one product. Newest day first.
 */
export function DailyTab({
  range,
  products,
  categories,
  filters,
  setFilters,
  onShowMovements,
}: {
  range: DateRange;
  products: Option[];
  categories: Option[];
  filters: Filters;
  setFilters: (f: (prev: Filters) => Filters) => void;
  onShowMovements: () => void;
}) {
  const { data, isLoading, error } = useStockDaily(range.from, range.to, {
    productId: filters.productId,
    categoryId: filters.productId ? null : filters.categoryId,
  });

  const days = useMemo(() => [...(data ?? [])].reverse(), [data]);
  const product = products.find((p) => p.id === filters.productId);
  const scope = product
    ? product.label
    : filters.categoryId
      ? categories.find((c) => c.id === filters.categoryId)?.label ?? "This category"
      : "All products";

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <FilterSelect
          label="Product"
          allLabel="All products"
          value={filters.productId}
          options={products}
          onChange={(productId) => setFilters((f) => ({ ...f, productId }))}
        />
        <FilterSelect
          label="Category"
          allLabel="All categories"
          value={filters.productId ? null : filters.categoryId}
          options={categories}
          onChange={(categoryId) => setFilters((f) => ({ ...f, categoryId, productId: null }))}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{scope}</span>: each day starts with the stock the day
          before ended with.
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onShowMovements}>
            <List className="mr-1.5 h-3.5 w-3.5" /> See each movement
          </Button>
          <ExportCsvButton
            filename={`stock-by-day-${range.from}-to-${range.to}.csv`}
            disabled={days.length === 0}
            getCsv={() =>
              toCsv(
                days.map((d) => ({ ...d, sales_value: d.sales_value.toFixed(2) })),
                [
                  { key: "day", header: "Day" },
                  { key: "opening", header: "Opening stock" },
                  { key: "received", header: "Received" },
                  { key: "sold", header: "Sold" },
                  { key: "returned", header: "Returned" },
                  { key: "lost", header: "Lost" },
                  { key: "found", header: "Found" },
                  { key: "transfers", header: "Transfers and production" },
                  { key: "other", header: "Other changes" },
                  { key: "unrecorded", header: "Changed with no record" },
                  { key: "closing", header: "Closing stock" },
                  { key: "sales_count", header: "Sales" },
                  { key: "sales_value", header: "Sales value" },
                ]
              )
            }
          />
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="py-16 text-center text-sm text-destructive">Couldn&apos;t load the figures. {error.message}</p>
      ) : (
        <TableCard
          minWidth={820}
          head={
            <tr>
              <Th>Day</Th>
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
          {days.map((d) => {
            const other = d.found + d.transfers + d.other;
            return (
              <tr key={d.day} className={cn(d.unrecorded !== 0 && "bg-danger-subtle/40")}>
                <Td className="whitespace-nowrap font-medium">{dayLabel(d.day)}</Td>
                <Td right>{qty(d.opening)}</Td>
                <Td right><Move n={d.received} signed /></Td>
                <Td right><Move n={-d.sold} /></Td>
                <Td right><Move n={d.returned} signed /></Td>
                <Td right><Move n={-d.lost} bad /></Td>
                <Td right><Move n={other} signed /></Td>
                <Td right><Move n={d.unrecorded} bad signed /></Td>
                <Td right className="font-semibold">{qty(d.closing)}</Td>
                <Td right className="whitespace-nowrap">
                  {d.sales_count ? (
                    <>
                      {money(d.sales_value)}
                      <span className="block text-xs text-muted-foreground">
                        {d.sales_count} {d.sales_count === 1 ? "sale" : "sales"}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground/50">–</span>
                  )}
                </Td>
              </tr>
            );
          })}
        </TableCard>
      )}
    </div>
  );
}
