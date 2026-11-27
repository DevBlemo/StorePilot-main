"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Database, Loader2, PackageSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DateRangePicker,
  getDateRange,
  type DateRange,
} from "@/components/reports/date-range-picker";
import { ExportCsvButton } from "@/components/reports/export-csv-button";
import {
  ReportsNotInstalledError,
  useProductProfitability,
  type ProductProfitRow,
} from "@/hooks/use-financials";
import { useAuthStore } from "@/stores/auth-store";
import { money, pct } from "@/lib/reports/money";
import { toCsv } from "@/lib/utils/csv";
import { cn } from "@/lib/utils/cn";

/**
 * Product profitability — which products earn, which sell, which sit, and
 * which cost money. Everything is from report_product_profitability
 * (migration 00092). A product sold without a cost price never gets a profit
 * figure; it goes to "Missing cost" instead, so it can't pose as profitable.
 */

/** Stock that would take longer than this to sell at the period's pace is slow. */
const SLOW_DAYS = 90;
/** Below this gross margin a product is flagged as low margin. */
const LOW_MARGIN = 0.15;
/** Returns above this share of units sold flag a product. */
const HIGH_RETURNS = 0.2;

type Enriched = ProductProfitRow & {
  profit: number | null;
  margin: number | null;
  daysOfCover: number | null;
  avgPrice: number | null;
  reasons: string[];
};

type TabKey = "profitable" | "bestsellers" | "slow" | "dead" | "losing" | "low_margin" | "missing";

const TABS: { key: TabKey; label: string; rule: string }[] = [
  { key: "profitable", label: "Most profitable", rule: "Highest gross profit in the period, on sales with a known cost." },
  { key: "bestsellers", label: "Bestsellers", rule: "Most units sold in the period." },
  { key: "slow", label: "Slow-moving", rule: `Stock on hand that would last over ${SLOW_DAYS} days at this period's rate of sale.` },
  { key: "dead", label: "Not selling", rule: "In stock but no sales at all in the period." },
  { key: "losing", label: "Losing money", rule: `Sold at a loss, priced below cost, or more than ${pct(HIGH_RETURNS, 0)} of units returned.` },
  { key: "low_margin", label: "Low margin", rule: `Gross margin under ${pct(LOW_MARGIN, 0)} on costed sales.` },
  { key: "missing", label: "Missing cost", rule: "No cost price, so profit can't be worked out. Most sold first." },
];

export function ProfitabilityReportClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(30));
  const [tab, setTab] = useState<TabKey>("profitable");
  const branchName = useAuthStore((s) => s.currentBranch?.name ?? "All branches");
  const { data, isLoading, error } = useProductProfitability(range.from, range.to);

  const days =
    Math.round(
      (new Date(`${range.to}T00:00:00`).getTime() -
        new Date(`${range.from}T00:00:00`).getTime()) /
        86_400_000
    ) + 1;

  const rows = useMemo<Enriched[]>(
    () =>
      (data ?? []).map((r) => {
        const profit = r.cogs !== null && r.units_sold > 0 ? r.net_sales - r.cogs : null;
        const margin = profit !== null && r.net_sales > 0 ? profit / r.net_sales : null;
        const rate = r.units_sold / days;
        const daysOfCover = r.stock > 0 && rate > 0 ? r.stock / rate : null;
        const avgPrice = r.units_sold > 0 ? r.net_sales / r.units_sold : null;
        const reasons: string[] = [];
        if (profit !== null && profit < 0) reasons.push("Sold at a loss");
        if (r.cost !== null && r.price !== null && r.price > 0 && r.price < r.cost) {
          reasons.push("Priced below cost");
        } else if (r.cost !== null && avgPrice !== null && avgPrice < r.cost && (profit ?? 0) >= 0) {
          reasons.push("Average sale below cost");
        }
        if (r.units_sold > 0 && r.returned_units / r.units_sold > HIGH_RETURNS) {
          reasons.push(`${pct(r.returned_units / r.units_sold, 0)} returned`);
        }
        return { ...r, profit, margin, daysOfCover, avgPrice, reasons };
      }),
    [data, days]
  );

  const lists = useMemo(() => {
    const sold = rows.filter((r) => r.units_sold > 0);
    return {
      profitable: sold.filter((r) => r.profit !== null && r.profit > 0).sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0)),
      bestsellers: [...sold].sort((a, b) => b.units_sold - a.units_sold || b.net_sales - a.net_sales),
      slow: rows
        .filter((r) => r.track_inventory && r.daysOfCover !== null && r.daysOfCover > SLOW_DAYS)
        .sort((a, b) => (b.daysOfCover ?? 0) - (a.daysOfCover ?? 0)),
      dead: rows
        .filter((r) => r.track_inventory && r.stock > 0 && r.units_sold === 0)
        .sort((a, b) => (b.stock_value_cost ?? b.stock_value_retail) - (a.stock_value_cost ?? a.stock_value_retail)),
      losing: rows.filter((r) => r.reasons.length > 0).sort((a, b) => (a.profit ?? 0) - (b.profit ?? 0)),
      low_margin: sold
        .filter((r) => r.margin !== null && r.margin >= 0 && r.margin < LOW_MARGIN)
        .sort((a, b) => (a.margin ?? 0) - (b.margin ?? 0)),
      missing: rows
        .filter((r) => r.cost === null || r.cost_status === "missing")
        .sort((a, b) => b.net_sales - a.net_sales || b.stock - a.stock),
    } satisfies Record<TabKey, Enriched[]>;
  }, [rows]);

  const totals = useMemo(() => {
    const stocked = rows.filter((r) => r.stock > 0);
    const costed = stocked.filter((r) => r.stock_value_cost !== null);
    return {
      soldCount: rows.filter((r) => r.units_sold > 0).length,
      stockValueCost: costed.reduce((s, r) => s + (r.stock_value_cost ?? 0), 0),
      stockValueRetail: stocked.reduce((s, r) => s + r.stock_value_retail, 0),
      stockedMissingCost: stocked.length - costed.length,
      deadValue: lists.dead.reduce((s, r) => s + (r.stock_value_cost ?? 0), 0),
      deadMissingCost: lists.dead.filter((r) => r.stock_value_cost === null).length,
    };
  }, [rows, lists.dead]);

  const active = TABS.find((t) => t.key === tab)!;
  const list = lists[tab];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/reports/financial" aria-label="Back to financial health">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1>Product profit</h1>
          <p className="text-sm text-muted-foreground">{branchName}</p>
        </div>
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {error instanceof ReportsNotInstalledError ? (
        <EmptyState
          icon={<Database />}
          title="Financial reports need a one-time database update"
          description="Run migration 00092_financial_reporting.sql in the Supabase SQL editor, then reload this page."
        />
      ) : isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="py-16 text-center text-sm text-destructive">
          Couldn&apos;t load the figures. {error.message}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <Tile label="Products sold" value={String(totals.soldCount)} hint={`of ${rows.length} active`} />
            <Tile
              label="Stock value at cost price"
              value={money(totals.stockValueCost)}
              hint={
                totals.stockedMissingCost > 0
                  ? `${totals.stockedMissingCost} stocked products have no cost`
                  : `${money(totals.stockValueRetail)} at selling price`
              }
            />
            <Tile
              label="Not selling, at cost"
              value={money(totals.deadValue)}
              hint={
                totals.deadMissingCost > 0
                  ? `${lists.dead.length} products, ${totals.deadMissingCost} without a cost`
                  : `${lists.dead.length} products`
              }
            />
            <Tile
              label="Missing cost price"
              value={String(lists.missing.length)}
              hint="Profit unknown for these"
              warn={lists.missing.length > 0}
            />
          </div>

          {/* Tabs as a scrolling chip row — seven choices don't fit a phone. */}
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-thin sm:mx-0 sm:px-0">
            {TABS.map((t) => {
              const on = t.key === tab;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  aria-pressed={on}
                  className={cn(
                    "flex h-9 shrink-0 items-center gap-2 rounded-md border pl-3 pr-1.5 text-sm font-medium transition-colors",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t.label}
                  <span
                    className={cn(
                      "flex h-6 min-w-6 items-center justify-center rounded-sm px-1.5 text-xs font-semibold tabular-nums",
                      on ? "bg-primary-foreground/20" : "bg-secondary text-foreground"
                    )}
                  >
                    {lists[t.key].length}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{active.rule}</p>
            <ExportCsvButton
              filename={`products-${tab}-${range.from}-to-${range.to}.csv`}
              disabled={list.length === 0}
              getCsv={() =>
                toCsv(
                  list.map((r) => ({
                    name: r.name,
                    category: r.category ?? "",
                    units_sold: r.units_sold,
                    net_sales: r.net_sales.toFixed(2),
                    cogs: r.cogs === null ? "" : r.cogs.toFixed(2),
                    gross_profit: r.profit === null ? "" : r.profit.toFixed(2),
                    margin_pct: r.margin === null ? "" : (r.margin * 100).toFixed(1),
                    stock: r.stock,
                    stock_value_cost: r.stock_value_cost === null ? "" : r.stock_value_cost.toFixed(2),
                    days_of_cover: r.daysOfCover === null ? "" : Math.round(r.daysOfCover),
                    last_sold: r.last_sold_at ? r.last_sold_at.slice(0, 10) : "",
                    cost_price: r.cost === null ? "" : r.cost,
                    selling_price: r.price ?? "",
                    flags: r.reasons.join("; "),
                  })),
                  [
                    { key: "name", header: "Product" },
                    { key: "category", header: "Category" },
                    { key: "units_sold", header: "Units sold" },
                    { key: "net_sales", header: "Net sales" },
                    { key: "cogs", header: "Cost of goods" },
                    { key: "gross_profit", header: "Gross profit" },
                    { key: "margin_pct", header: "Margin %" },
                    { key: "stock", header: "Stock" },
                    { key: "stock_value_cost", header: "Stock value at cost" },
                    { key: "days_of_cover", header: "Days of cover" },
                    { key: "last_sold", header: "Last sold" },
                    { key: "cost_price", header: "Cost price" },
                    { key: "selling_price", header: "Selling price" },
                    { key: "flags", header: "Flags" },
                  ]
                )
              }
            />
          </div>

          {list.length === 0 ? (
            <EmptyState
              icon={<PackageSearch />}
              title="Nothing here for this period"
              description={tab === "missing" ? "Every product has a cost price." : "Try a longer date range."}
            />
          ) : (
            <ProductTable tab={tab} rows={list.slice(0, 200)} />
          )}
          {list.length > 200 && (
            <p className="text-center text-xs text-muted-foreground">
              Showing the first 200 of {list.length}. Export CSV for the full list.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Tile({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="type-label text-muted-foreground">{label}</p>
        <p className={cn("mt-2 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl", warn && "text-warning")}>
          {value}
        </p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

/** Columns that answer each tab's question; the rest stay off screen. */
function ProductTable({ tab, rows }: { tab: TabKey; rows: Enriched[] }) {
  const cols: { head: string; cell: (r: Enriched) => React.ReactNode; className?: string }[] = (() => {
    const sold = { head: "Sold", cell: (r: Enriched) => fmtQty(r.units_sold), className: "text-right" };
    const sales = { head: "Net sales", cell: (r: Enriched) => money(r.net_sales), className: "text-right" };
    const profit = {
      head: "Gross profit",
      cell: (r: Enriched) =>
        r.profit === null ? <span className="text-muted-foreground">Unknown</span> : (
          <span className={r.profit < 0 ? "text-destructive" : undefined}>{money(r.profit)}</span>
        ),
      className: "text-right",
    };
    const margin = { head: "Margin", cell: (r: Enriched) => pct(r.margin), className: "text-right" };
    const stock = { head: "In stock", cell: (r: Enriched) => fmtQty(r.stock), className: "text-right" };
    const value = {
      head: "Stock value",
      cell: (r: Enriched) =>
        r.stock_value_cost !== null ? money(r.stock_value_cost) : (
          <span className="text-muted-foreground">No cost</span>
        ),
      className: "text-right",
    };
    switch (tab) {
      case "profitable":
        return [sold, sales, profit, margin];
      case "bestsellers":
        return [sold, sales, profit, stock];
      case "slow":
        return [
          stock,
          sold,
          { head: "Days of cover", cell: (r) => (r.daysOfCover !== null ? Math.round(r.daysOfCover).toLocaleString() : "–"), className: "text-right" },
          value,
        ];
      case "dead":
        return [
          stock,
          value,
          { head: "Last sold", cell: (r) => (r.last_sold_at ? fmtDate(r.last_sold_at) : "Never"), className: "text-right" },
        ];
      case "losing":
        return [
          { head: "Why", cell: (r) => <Reasons reasons={r.reasons} /> },
          sold,
          profit,
          {
            head: "Price · cost",
            cell: (r) => `${money(r.price)} · ${money(r.cost)}`,
            className: "text-right whitespace-nowrap",
          },
        ];
      case "low_margin":
        return [sold, sales, profit, margin];
      case "missing":
        return [sold, sales, stock, { head: "Selling price", cell: (r) => money(r.price), className: "text-right" }];
    }
  })();

  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-secondary/60">
            <tr>
              <th className="type-label px-4 py-2.5 text-left text-muted-foreground">Product</th>
              {cols.map((c) => (
                <th key={c.head} className={cn("type-label px-4 py-2.5 text-muted-foreground", c.className ?? "text-left")}>
                  {c.head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.product_id} className="transition-colors hover:bg-accent/40">
                <td className="max-w-[260px] px-4 py-2.5">
                  <Link href={`/products/${r.product_id}`} className="block truncate font-medium hover:underline">
                    {r.name}
                  </Link>
                  <span className="block truncate text-xs text-muted-foreground">
                    {r.category || "No category"}
                    {r.cost_status === "estimated" && r.units_sold > 0 && " · cost estimated"}
                  </span>
                </td>
                {cols.map((c) => (
                  <td key={c.head} className={cn("px-4 py-2.5 tabular-nums", c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Reasons({ reasons }: { reasons: string[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {reasons.map((r) => (
        <span key={r} className="rounded-sm bg-danger-subtle px-1.5 py-0.5 text-xs font-semibold text-destructive">
          {r}
        </span>
      ))}
    </span>
  );
}

const fmtQty = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : n.toFixed(2));
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" });
