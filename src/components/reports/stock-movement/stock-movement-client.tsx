"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, ChevronRight, Database, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { DateRangePicker, getDateRange, type DateRange } from "@/components/reports/date-range-picker";
import {
  StockMovementNotInstalledError,
  useStaffStockActivity,
  useStockFlags,
  useStockSummary,
} from "@/hooks/use-stock-movement";
import { useAuthStore } from "@/stores/auth-store";
import { money } from "@/lib/reports/money";
import { cn } from "@/lib/utils/cn";
import { qty, Tile, who } from "./shared";
import { ProductsTab } from "./products-tab";
import { DailyTab } from "./daily-tab";
import { MovementsTab } from "./movements-tab";
import { StaffTab } from "./staff-tab";
import { FlagsTab } from "./flags-tab";

/**
 * Stock movement: how every product's stock went up and down, who did it,
 * and what needs a closer look. Built on migration 00100; every figure comes
 * from the stock records and the activity trail, not from anything a
 * cashier reports.
 */

export type TabKey = "attention" | "products" | "daily" | "movements" | "staff";

export type Filters = {
  categoryId: string | null;
  productId: string | null;
  userId: string | null;
  kindGroup: string | null;
};

export type Option = { id: string; label: string };

const TABS: { key: TabKey; label: string }[] = [
  { key: "attention", label: "Needs attention" },
  { key: "products", label: "Products" },
  { key: "daily", label: "Day by day" },
  { key: "movements", label: "Every movement" },
  { key: "staff", label: "Staff" },
];

export function StockMovementClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(7));
  const [tab, setTab] = useState<TabKey>("attention");
  const [filters, setFilters] = useState<Filters>({
    categoryId: null,
    productId: null,
    userId: null,
    kindGroup: null,
  });
  const branchName = useAuthStore((s) => s.currentBranch?.name ?? "All branches");

  const summary = useStockSummary(range.from, range.to);
  const flags = useStockFlags(range.from, range.to);
  const staff = useStaffStockActivity(range.from, range.to);

  const rows = useMemo(() => summary.data ?? [], [summary.data]);

  const products = useMemo<Option[]>(
    () =>
      rows
        .map((r) => ({ id: r.product_id, label: r.product_name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows]
  );
  const categories = useMemo<Option[]>(() => {
    const seen = new Map<string, string>();
    for (const r of rows) if (r.category_id) seen.set(r.category_id, r.category_name ?? "Unnamed");
    return [...seen].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [rows]);
  const people = useMemo<Option[]>(
    () =>
      (staff.data ?? [])
        .filter((s) => s.user_id)
        .map((s) => ({ id: s.user_id!, label: who(s.user_name, s.user_id) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [staff.data]
  );

  const totals = useMemo(() => {
    let sold = 0, received = 0, lost = 0, lostValue = 0, salesValue = 0, unrecorded = 0;
    for (const r of rows) {
      sold += r.sold;
      received += r.received;
      lost += r.lost;
      lostValue += r.lost * (r.cost_price ?? 0);
      salesValue += r.sales_value;
      if (r.unrecorded !== 0) unrecorded += 1;
    }
    return { sold, received, lost, lostValue, salesValue, unrecorded };
  }, [rows]);

  const high = (flags.data ?? []).filter((f) => f.severity === "high").length;
  const flagCount = flags.data?.length ?? 0;

  const notInstalled =
    summary.error instanceof StockMovementNotInstalledError ||
    flags.error instanceof StockMovementNotInstalledError;

  /** Jump to the movements of one product or person. */
  function showMovements(next: Partial<Filters>) {
    setFilters((f) => ({ ...f, ...next }));
    setTab("movements");
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/reports" aria-label="Back to reports">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1>Stock movement</h1>
          <p className="text-sm text-muted-foreground">
            {branchName} · how stock went up and down, who did it, and what needs a look
          </p>
        </div>
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {notInstalled ? (
        <EmptyState
          icon={<Database />}
          title="Stock movement needs a one-time database update"
          description="Run migrations 00099_stock_adjustment_dates.sql and 00100_stock_movement_tracking.sql in the Supabase SQL editor, then reload this page."
        />
      ) : summary.isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : summary.error ? (
        <p className="py-16 text-center text-sm text-destructive">
          Couldn&apos;t load the figures. {summary.error.message}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <Tile
              label="Units sold"
              value={qty(totals.sold)}
              hint={`${money(totals.salesValue)} in sales`}
              onClick={() => setTab("products")}
            />
            <Tile
              label="Units received"
              value={qty(totals.received)}
              hint="Deliveries, opening stock and production"
              onClick={() => showMovements({ kindGroup: "received", productId: null, userId: null })}
            />
            <Tile
              label="Units lost"
              value={qty(totals.lost)}
              tone={totals.lost > 0 ? "warn" : undefined}
              hint={totals.lostValue > 0 ? `${money(totals.lostValue)} at cost price` : "Damage, theft and short counts"}
              onClick={() => showMovements({ kindGroup: "losses", productId: null, userId: null })}
            />
            <Tile
              label="Changed with no record"
              value={`${totals.unrecorded} ${totals.unrecorded === 1 ? "product" : "products"}`}
              tone={totals.unrecorded > 0 ? "danger" : undefined}
              hint={totals.unrecorded > 0 ? "Stock moved and nobody said why" : "Every change has a reason"}
              onClick={() => showMovements({ kindGroup: "unrecorded", productId: null, userId: null })}
            />
          </div>

          {high > 0 && tab !== "attention" && (
            <button
              type="button"
              onClick={() => setTab("attention")}
              className="flex w-full items-center gap-2 rounded-lg border border-destructive/40 bg-danger-subtle px-3 py-2.5 text-left text-sm"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
              <span className="flex-1">
                <span className="font-semibold">{high} serious {high === 1 ? "issue" : "issues"}</span> in this
                period need a look.
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
          )}

          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-thin sm:mx-0 sm:px-0">
            {TABS.map((t) => {
              const on = t.key === tab;
              const count = t.key === "attention" ? flagCount : null;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  aria-pressed={on}
                  className={cn(
                    "flex h-9 shrink-0 items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors",
                    count !== null && "pr-1.5",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t.label}
                  {count !== null && (
                    <span
                      className={cn(
                        "flex h-6 min-w-6 items-center justify-center rounded-sm px-1.5 text-xs font-semibold tabular-nums",
                        on
                          ? "bg-primary-foreground/20"
                          : high > 0
                            ? "bg-danger-subtle text-destructive"
                            : "bg-secondary text-foreground"
                      )}
                    >
                      {flags.isLoading ? "…" : count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {tab === "attention" && (
            <FlagsTab
              range={range}
              query={flags}
              people={people}
              onShowProduct={(productId) => showMovements({ productId, userId: null, kindGroup: null, categoryId: null })}
              onShowPerson={(userId) => showMovements({ userId, productId: null, kindGroup: null, categoryId: null })}
            />
          )}
          {tab === "products" && (
            <ProductsTab
              range={range}
              rows={rows}
              categories={categories}
              filters={filters}
              setFilters={setFilters}
              onOpenProduct={(productId) => {
                setFilters((f) => ({ ...f, productId }));
                setTab("daily");
              }}
            />
          )}
          {tab === "daily" && (
            <DailyTab
              range={range}
              products={products}
              categories={categories}
              filters={filters}
              setFilters={setFilters}
              onShowMovements={() => setTab("movements")}
            />
          )}
          {tab === "movements" && (
            <MovementsTab
              range={range}
              products={products}
              categories={categories}
              people={people}
              filters={filters}
              setFilters={setFilters}
            />
          )}
          {tab === "staff" && (
            <StaffTab
              range={range}
              query={staff}
              onShowPerson={(userId) => showMovements({ userId, productId: null, kindGroup: null, categoryId: null })}
            />
          )}
        </>
      )}
    </div>
  );
}
