"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Database,
  Loader2,
  PackageX,
  Receipt,
  TriangleAlert,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  ReportsNotInstalledError,
  toProfitAndLoss,
  useFinancialSummary,
  useFinancialTrend,
  useProductProfitability,
} from "@/hooks/use-financials";
import { useOrders } from "@/hooks/use-orders";
import { useInventory, type InventoryWithProduct } from "@/hooks/use-inventory";
import { stockStatusOf } from "@/lib/inventory/stock-status";
import { Badge } from "@/components/ui/badge";
import { useAuthStore } from "@/stores/auth-store";
import { usePermissions } from "@/hooks/use-permissions";
import { change, compactMoney, money, pct } from "@/lib/reports/money";
import { cn } from "@/lib/utils/cn";

/**
 * The home screen: today against yesterday, the last 30 days of sales, the
 * latest orders, and the month's money in one card. Every figure is live —
 * the same database aggregates as Financial health (migration 00092), so the
 * two screens can never disagree. This replaces a page of fixed zeros.
 */

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function useDates() {
  // Computed once on mount; "today" doesn't change under a cashier's feet.
  const [dates] = useState(() => {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const monthAgo = new Date(now);
    monthAgo.setDate(now.getDate() - 29);
    return { today: iso(now), yesterday: iso(yesterday), monthAgo: iso(monthAgo) };
  });
  return dates;
}

export function OverviewDashboard() {
  const { today, yesterday, monthAgo } = useDates();
  const branch = useAuthStore((s) => s.currentBranch);
  const { hasBo } = usePermissions();
  const canSeeExpenses = hasBo("view_expenses");

  const todayQ = useFinancialSummary(today, today);
  const yesterdayQ = useFinancialSummary(yesterday, yesterday);
  const monthQ = useFinancialSummary(monthAgo, today);
  const trend = useFinancialTrend(monthAgo, today, "day");
  const orders = useOrders({ branch_id: branch?.id });

  if (todayQ.error instanceof ReportsNotInstalledError) {
    return (
      <EmptyState
        icon={<Database />}
        title="Your dashboard needs a one-time database update"
        description="Run migration 00092_financial_reporting.sql in the Supabase SQL editor, then reload this page."
      />
    );
  }

  const t = todayQ.data ? toProfitAndLoss(todayQ.data) : null;
  const y = yesterdayQ.data ? toProfitAndLoss(yesterdayQ.data) : null;
  const tAov = t && todayQ.data!.orders > 0 ? t.netSales / todayQ.data!.orders : 0;
  const yAov = y && yesterdayQ.data!.orders > 0 ? y.netSales / yesterdayQ.data!.orders : 0;

  return (
    <div className="space-y-6">
      {/* Today */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Kpi
          label="Today's sales"
          value={t ? money(t.netSales) : null}
          delta={t && y ? change(t.netSales, y.netSales) : null}
          base={y ? money(y.netSales) : undefined}
        />
        <Kpi
          label="Orders"
          value={todayQ.data ? String(todayQ.data.orders) : null}
          delta={todayQ.data && yesterdayQ.data ? change(todayQ.data.orders, yesterdayQ.data.orders) : null}
          base={yesterdayQ.data ? String(yesterdayQ.data.orders) : undefined}
        />
        <Kpi
          label="Average sale"
          value={t ? money(tAov) : null}
          delta={t && y ? change(tAov, yAov) : null}
          base={y ? money(yAov) : undefined}
        />
        <Kpi
          label="Items sold"
          value={todayQ.data ? fmtQty(Number(todayQ.data.units)) : null}
          delta={todayQ.data && yesterdayQ.data ? change(Number(todayQ.data.units), Number(yesterdayQ.data.units)) : null}
          base={yesterdayQ.data ? fmtQty(Number(yesterdayQ.data.units)) : undefined}
        />
      </div>

      {hasBo("bo_manage_items") && <RunningLow />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-7">
        {/* Last 30 days */}
        <Card className="lg:col-span-4">
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-2">
            <div>
              <CardTitle>Sales, last 30 days</CardTitle>
              {monthQ.data && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {money(toProfitAndLoss(monthQ.data).netSales)} net · {monthQ.data.orders} orders
                </p>
              )}
            </div>
            <Link href="/reports" className="shrink-0 text-sm font-medium text-brand-text hover:underline">
              Reports
            </Link>
          </CardHeader>
          <CardContent>
            <SalesChart points={trend.data ?? []} loading={trend.isLoading} />
          </CardContent>
        </Card>

        {/* Latest orders */}
        <Card className="lg:col-span-3">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle>Recent orders</CardTitle>
            <Link href="/orders" className="text-sm font-medium text-brand-text hover:underline">
              All orders
            </Link>
          </CardHeader>
          <CardContent>
            {orders.isLoading ? (
              <div className="flex h-56 items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : !orders.data?.length ? (
              <EmptyState
                icon={<Receipt />}
                title="No orders yet"
                description="Sales from the till and recorded sales appear here."
                className="py-8"
              />
            ) : (
              <ul className="-mx-2 divide-y divide-border">
                {orders.data.slice(0, 6).map((o) => {
                  const items = o.order_items ?? [];
                  const what =
                    items.length === 0
                      ? "No items"
                      : items.length === 1
                      ? items[0].product_name
                      : `${items[0].product_name} + ${items.length - 1} more`;
                  return (
                    <li key={o.id}>
                      <Link
                        href={`/orders/${o.id}`}
                        className="flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-accent/40"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{what}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {when(o.created_at)}
                            {o.customers?.name ? ` · ${o.customers.name}` : ""}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p
                            className={cn(
                              "text-sm font-semibold tabular-nums",
                              o.status !== "completed" && "text-muted-foreground line-through"
                            )}
                          >
                            {money(Number(o.total_amount))}
                          </p>
                          {o.status !== "completed" && (
                            <p className="text-xs capitalize text-muted-foreground">{o.status}</p>
                          )}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* The month's money, in one line each, with the way into the detail. */}
      {monthQ.data && (
        <MoneySnapshot summary={monthQ.data} canSeeExpenses={canSeeExpenses} />
      )}

      {hasBo("bo_manage_items") && <StockOnHand today={today} />}
    </div>
  );
}

/**
 * Products at or below their reorder point, worst first. Only shown when
 * something needs restocking: a healthy shop shouldn't get another card.
 */
function RunningLow() {
  const { data, isLoading } = useInventory();
  if (isLoading || !data) return null;

  const rows = data
    .map((r) => ({ row: r, status: stockStatusOf(Number(r.quantity), Number(r.reorder_point)) }))
    .filter((r) => r.status !== "in_stock")
    // Out of stock first, then the lowest relative to its reorder point.
    .sort((a, b) =>
      a.status !== b.status
        ? a.status === "out_of_stock" ? -1 : 1
        : ratio(a.row) - ratio(b.row)
    );
  if (rows.length === 0) return null;

  const out = rows.filter((r) => r.status === "out_of_stock").length;
  const low = rows.length - out;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-2">
        <div>
          <CardTitle>Running low</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {[out ? `${out} out of stock` : null, low ? `${low} low` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <Link
          href={out ? "/inventory?status=out_of_stock" : "/inventory?status=low_stock"}
          className="shrink-0 text-sm font-medium text-brand-text hover:underline"
        >
          See all
        </Link>
      </CardHeader>
      <CardContent>
        <ul className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {rows.slice(0, 6).map(({ row, status }) => (
            <li
              key={row.id}
              className="flex items-center gap-3 py-2"
            >
              <PackageX className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{row.products?.name ?? "Product"}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {fmtQty(Number(row.quantity))} left
                  {row.branches?.name ? ` · ${row.branches.name}` : ""}
                </p>
              </div>
              <Badge variant={status === "out_of_stock" ? "destructive" : "warning"} className="shrink-0">
                {status === "out_of_stock" ? "Out" : "Low"}
              </Badge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

const ratio = (r: InventoryWithProduct) =>
  Number(r.reorder_point) > 0 ? Number(r.quantity) / Number(r.reorder_point) : Number(r.quantity);

function Kpi({
  label,
  value,
  delta,
  base,
}: {
  label: string;
  value: string | null;
  delta: number | null;
  base?: string;
}) {
  const up = delta !== null && delta > 0.0005;
  const down = delta !== null && delta < -0.0005;
  return (
    <Card>
      <CardContent className="p-4">
        <p className="type-label text-muted-foreground">{label}</p>
        {value === null ? (
          <div className="mt-3 h-7 w-24 animate-pulse rounded-sm bg-secondary" />
        ) : (
          <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">{value}</p>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          {delta !== null && (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-semibold",
                up && "text-success",
                down && "text-destructive"
              )}
            >
              {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : down ? <ArrowDownRight className="h-3.5 w-3.5" /> : null}
              {pct(Math.abs(delta), 0)}
            </span>
          )}
          {base !== undefined && <span>Yesterday {base}</span>}
        </p>
      </CardContent>
    </Card>
  );
}

function MoneySnapshot({
  summary,
  canSeeExpenses,
}: {
  summary: Parameters<typeof toProfitAndLoss>[0];
  canSeeExpenses: boolean;
}) {
  const pl = toProfitAndLoss(summary);
  const partial = pl.costCoverage < 0.995;
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6 lg:flex-row lg:items-center">
        <div className="grid flex-1 grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Net sales, 30 days" value={money(pl.netSales)} />
          <Stat
            label={partial ? "Gross profit (costed)" : "Gross profit"}
            value={pl.grossProfitKnown ? money(pl.grossProfit) : "Unknown"}
            hint={pl.grossMargin !== null ? `${pct(pl.grossMargin)} margin` : undefined}
          />
          <Stat label="Expenses" value={canSeeExpenses ? money(pl.expenses) : "Hidden"} />
          <Stat
            label="Net profit"
            value={!canSeeExpenses ? "Hidden" : pl.netProfit === null ? "Unknown" : money(pl.netProfit)}
          />
        </div>
        <div className="flex flex-col gap-2 lg:w-72">
          {partial && (
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              Profit is known for {pct(pl.costCoverage, 0)} of these sales.{" "}
              {summary.active_products_missing_cost} products need a cost price.
            </p>
          )}
          <Link
            href="/reports/financial"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-semibold transition-colors hover:bg-accent"
          >
            Profit and loss <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * What the stock on the shelves is worth right now. At cost is what it
 * cost you; at selling price is what it brings in if it all sells. Products
 * without a cost price can't be valued at cost, so they're counted and
 * named rather than silently treated as worthless.
 */
function StockOnHand({ today }: { today: string }) {
  const { data } = useProductProfitability(today, today);
  if (!data) return null;

  let atCost = 0;
  let atPrice = 0;
  let noCost = 0;
  let lines = 0;
  for (const r of data) {
    if (!r.track_inventory || r.stock <= 0) continue;
    lines += 1;
    atPrice += r.stock_value_retail;
    if (r.stock_value_cost === null) noCost += 1;
    else atCost += r.stock_value_cost;
  }
  if (lines === 0) return null;

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6 lg:flex-row lg:items-center">
        <div className="grid flex-1 grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat
            label="Stock value, at cost"
            value={noCost === lines ? "Unknown" : money(atCost)}
            hint={noCost > 0 && noCost < lines ? "Products with a cost only" : undefined}
          />
          <Stat label="SALES VALUE AT SELLING PRICE" value={money(atPrice)} />
          <Stat label="Products in stock" value={lines.toLocaleString()} />
          <Stat label="Missing cost price" value={noCost.toLocaleString()} />
        </div>
        <div className="flex flex-col gap-2 lg:w-72">
          {noCost > 0 && (
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              Add cost prices to see what all your stock is worth.
            </p>
          )}
          <Link
            href={noCost > 0 ? "/products?cost=missing" : "/inventory"}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-semibold transition-colors hover:bg-accent"
          >
            {noCost > 0 ? "Add cost prices" : "View stock"} <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <p className="type-label text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-lg font-semibold tracking-tight tabular-nums">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function SalesChart({
  points,
  loading,
}: {
  points: { bucket: string; net_sales: number }[];
  loading: boolean;
}) {
  const [color, setColor] = useState("#46781f");
  useEffect(() => {
    const read = () =>
      setColor(getComputedStyle(document.documentElement).getPropertyValue("--chart-1").trim() || "#46781f");
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  const data = points.map((p) => ({ bucket: p.bucket, net_sales: Number(p.net_sales) }));
  if (!data.some((d) => d.net_sales !== 0)) {
    return (
      <EmptyState
        icon={<Receipt />}
        title="No sales in the last 30 days"
        description="Sales rung up at the till appear here as they happen."
        className="py-10"
      />
    );
  }
  const day = (v: string) => new Date(v).toLocaleDateString("en-GH", { day: "numeric", month: "short" });
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="sp-sales-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.16} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="bucket"
            tickFormatter={day}
            tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
            minTickGap={20}
          />
          <YAxis
            tickFormatter={compactMoney}
            tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <RechartsTooltip
            cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-sm">
                  <p className="font-semibold text-foreground">{day(String(label))}</p>
                  <p className="text-muted-foreground">
                    Net sales <span className="tabular-nums text-foreground">{money(payload[0].value as number)}</span>
                  </p>
                </div>
              ) : null
            }
          />
          <Area
            type="monotone"
            dataKey="net_sales"
            name="Net sales"
            stroke={color}
            strokeWidth={2}
            fill="url(#sp-sales-fill)"
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const fmtQty = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : n.toFixed(2));

function when(isoStr: string): string {
  const d = new Date(isoStr);
  const today = new Date();
  const time = d.toLocaleTimeString("en-GH", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `Today ${time}`;
  return `${d.toLocaleDateString("en-GH", { day: "numeric", month: "short" })} ${time}`;
}
