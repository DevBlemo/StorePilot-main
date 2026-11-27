"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowLeftRight, Clock, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ExportCsvButton } from "@/components/reports/export-csv-button";
import type { DateRange } from "@/components/reports/date-range-picker";
import { MOVEMENT_LIMIT, useStockMovementLines } from "@/hooks/use-stock-movement";
import { KIND_GROUPS, KIND_LABEL } from "@/lib/stock-movement/kinds";
import { toCsv } from "@/lib/utils/csv";
import { cn } from "@/lib/utils/cn";
import { dateTime, FilterSelect, KindBadge, qty, sameDay, who } from "./shared";
import type { Filters, Option } from "./stock-movement-client";

/**
 * Every stock movement in the period, newest first: what, how many, the
 * stock left after it, who did it, and when it was really entered.
 */
export function MovementsTab({
  range,
  products,
  categories,
  people,
  filters,
  setFilters,
}: {
  range: DateRange;
  products: Option[];
  categories: Option[];
  people: Option[];
  filters: Filters;
  setFilters: (f: (prev: Filters) => Filters) => void;
}) {
  const group = KIND_GROUPS.find((g) => g.key === filters.kindGroup) ?? null;
  const { data, isLoading, error } = useStockMovementLines(range.from, range.to, {
    productId: filters.productId,
    categoryId: filters.productId ? null : filters.categoryId,
    userId: filters.userId,
    kinds: group?.kinds ?? null,
  });
  const lines = useMemo(() => data ?? [], [data]);
  const filtered = !!(filters.productId || filters.categoryId || filters.userId || filters.kindGroup);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
        <FilterSelect
          label="Done by"
          allLabel="Everyone"
          value={filters.userId}
          options={people}
          onChange={(userId) => setFilters((f) => ({ ...f, userId }))}
        />
        <FilterSelect
          label="Type"
          allLabel="Every type"
          value={filters.kindGroup}
          options={KIND_GROUPS.map((g) => ({ id: g.key, label: g.label }))}
          onChange={(kindGroup) => setFilters((f) => ({ ...f, kindGroup }))}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {isLoading
            ? "Loading…"
            : `${lines.length.toLocaleString()} ${lines.length === 1 ? "movement" : "movements"}, newest first.`}
          {lines.length >= MOVEMENT_LIMIT && " Only the newest are shown; pick a shorter period or a filter."}
        </p>
        <div className="flex gap-2">
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters(() => ({ productId: null, categoryId: null, userId: null, kindGroup: null }))}
            >
              <X className="mr-1.5 h-3.5 w-3.5" /> Clear filters
            </Button>
          )}
          <ExportCsvButton
            filename={`stock-movements-${range.from}-to-${range.to}.csv`}
            disabled={lines.length === 0}
            getCsv={() =>
              toCsv(
                lines.map((l) => ({
                  when: l.occurred_at,
                  entered: l.recorded_at,
                  product: l.product_name,
                  category: l.category_name ?? "",
                  type: KIND_LABEL[l.kind] ?? l.kind,
                  change: l.quantity,
                  stock_after: l.balance_after,
                  by: who(l.user_name, l.user_id),
                  role: l.user_role ?? "",
                  notes: l.notes ?? "",
                  sale: l.order_id ?? "",
                })),
                [
                  { key: "when", header: "When" },
                  { key: "entered", header: "Entered on" },
                  { key: "product", header: "Product" },
                  { key: "category", header: "Category" },
                  { key: "type", header: "Type" },
                  { key: "change", header: "Change" },
                  { key: "stock_after", header: "Stock after" },
                  { key: "by", header: "Done by" },
                  { key: "role", header: "Role" },
                  { key: "notes", header: "Notes" },
                  { key: "sale", header: "Sale ID" },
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
        <p className="py-16 text-center text-sm text-destructive">Couldn&apos;t load the movements. {error.message}</p>
      ) : lines.length === 0 ? (
        <EmptyState
          icon={<ArrowLeftRight />}
          title="No stock movements"
          description={filtered ? "Nothing matches these filters in this period." : "Nothing moved in this period."}
        />
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {lines.map((l) => {
            const late = l.source === "record" && !sameDay(l.occurred_at, l.recorded_at);
            return (
              <div
                key={l.id}
                className={cn("flex gap-3 px-3 py-2.5 sm:px-4", l.kind === "unrecorded" && "bg-danger-subtle/40")}
              >
                <div
                  className={cn(
                    "w-14 shrink-0 text-right text-base font-semibold tabular-nums sm:w-16",
                    l.quantity > 0 ? "text-success" : "text-foreground",
                    l.kind === "unrecorded" && "text-destructive"
                  )}
                >
                  {qty(l.quantity, { signed: true })}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <button
                      type="button"
                      onClick={() => setFilters((f) => ({ ...f, productId: l.product_id }))}
                      className="truncate text-left text-sm font-medium hover:underline"
                    >
                      {l.product_name}
                    </button>
                    <KindBadge kind={l.kind} />
                  </div>
                  {(l.notes || l.qty_before !== null) && (
                    <p className="break-words text-xs text-muted-foreground">
                      {l.kind === "unrecorded" && l.qty_before !== null
                        ? `Stock went from ${qty(l.qty_before)} to ${qty(l.qty_after)}`
                        : l.notes}
                    </p>
                  )}
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    <span>{dateTime(l.occurred_at)}</span>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => l.user_id && setFilters((f) => ({ ...f, userId: l.user_id }))}
                      className={cn(l.user_id && "hover:underline")}
                    >
                      {who(l.user_name, l.user_id)}
                      {l.user_role && ` (${l.user_role})`}
                    </button>
                    {late && (
                      <span className="inline-flex items-center gap-1 text-warning">
                        <Clock className="h-3 w-3" /> entered {dateTime(l.recorded_at)}
                      </span>
                    )}
                    {l.order_id && (
                      <>
                        <span>·</span>
                        <Link href={`/orders/${l.order_id}`} className="font-medium text-foreground hover:underline">
                          View sale
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold tabular-nums">{qty(l.balance_after)}</p>
                  <p className="text-[11px] text-muted-foreground">left</p>
                </div>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
