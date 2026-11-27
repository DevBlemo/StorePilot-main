"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Database,
  Info,
  Loader2,
  PackageSearch,
  TriangleAlert,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DateRangePicker,
  getDateRange,
  type DateRange,
} from "@/components/reports/date-range-picker";
import {
  ReportsNotInstalledError,
  previousPeriod,
  toProfitAndLoss,
  useFinancialSummary,
  useFinancialTrend,
  type FinancialSummary,
  type ProfitAndLoss,
  type TrendPoint,
} from "@/hooks/use-financials";
import { usePermissions } from "@/hooks/use-permissions";
import { useAuthStore } from "@/stores/auth-store";
import { change, compactMoney, money, pct } from "@/lib/reports/money";
import { cn } from "@/lib/utils/cn";

/**
 * Financial health — the profit and loss picture for a period, compared with
 * the period before it.
 *
 * Every number comes from report_financial_summary / _trend (migration
 * 00092). Where the data can't support a figure — sales of products with no
 * cost price, expenses the viewer may not see — the screen says what's
 * missing and how to supply it rather than showing a number that looks
 * right and isn't.
 */
export function FinancialReportClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(30));
  const prev = previousPeriod(range.from, range.to);
  const branchName = useAuthStore((s) => s.currentBranch?.name ?? "All branches");
  const { hasBo } = usePermissions();
  // Expenses are only readable with expense access; without it the database
  // returns none, which would show a profit that ignores every expense.
  const canSeeExpenses = hasBo("view_expenses");

  const current = useFinancialSummary(range.from, range.to);
  const previous = useFinancialSummary(prev.from, prev.to);
  const days =
    Math.round(
      (new Date(`${range.to}T00:00:00`).getTime() -
        new Date(`${range.from}T00:00:00`).getTime()) /
        86_400_000
    ) + 1;
  const bucket: "day" | "week" | "month" = days <= 31 ? "day" : days <= 180 ? "week" : "month";
  const trend = useFinancialTrend(range.from, range.to, bucket);

  const pl = current.data ? withExpenseAccess(toProfitAndLoss(current.data), canSeeExpenses) : null;
  const plPrev = previous.data ? withExpenseAccess(toProfitAndLoss(previous.data), canSeeExpenses) : null;

  const findings = useMemo(
    () =>
      current.data && pl
        ? buildFindings(current.data, pl, previous.data ?? null, plPrev, days, canSeeExpenses)
        : [],
    [current.data, previous.data, pl, plPrev, days, canSeeExpenses]
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/reports" aria-label="Back to reports">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1>Profit and loss</h1>
          <p className="text-sm text-muted-foreground">
            {branchName} · compared with the previous {days} days
          </p>
        </div>
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {current.error instanceof ReportsNotInstalledError ? (
        <EmptyState
          icon={<Database />}
          title="Financial reports need a one-time database update"
          description="Run migration 00092_financial_reporting.sql in the Supabase SQL editor, then reload this page."
        />
      ) : current.isLoading || !current.data || !pl ? (
        current.error ? (
          <p className="py-16 text-center text-sm text-destructive">
            Couldn&apos;t load the figures. {current.error.message}
          </p>
        ) : (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )
      ) : current.data.orders === 0 && pl.expenses === 0 ? (
        <EmptyState
          icon={<Info />}
          title="No sales or expenses in this period"
          description="Pick a different date range to see how the business performed."
        />
      ) : (
        <>
          <DataQuality summary={current.data} pl={pl} />

          {/* Headline figures */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <Kpi
              label="Net sales"
              value={money(pl.netSales)}
              delta={plPrev ? change(pl.netSales, plPrev.netSales) : null}
              goodWhenUp
              hint={`${current.data.orders} orders`}
            />
            <Kpi
              label={pl.costCoverage < 0.995 ? "Gross profit (costed sales)" : "Gross profit"}
              value={pl.grossProfitKnown ? money(pl.grossProfit) : "Unknown"}
              delta={plPrev && plPrev.costedSales > 0 && pl.costedSales > 0 ? change(pl.grossProfit, plPrev.grossProfit) : null}
              goodWhenUp
              hint={pl.grossMargin !== null ? `${pct(pl.grossMargin)} margin` : "Needs cost prices"}
              tone={pl.costedSales > 0 ? (pl.grossProfit >= 0 ? "good" : "bad") : undefined}
            />
            <Kpi
              label="Net profit"
              value={!canSeeExpenses ? "Hidden" : pl.netProfit === null ? "Unknown" : money(pl.netProfit)}
              delta={canSeeExpenses && plPrev?.netProfit != null && pl.netProfit !== null ? change(pl.netProfit, plPrev.netProfit) : null}
              goodWhenUp
              hint={
                !canSeeExpenses
                  ? "Needs expense access"
                  : pl.netProfit === null
                  ? "Needs cost prices for every sale"
                  : // Stock losses are the one deduction no other card shows, so
                    // name them here: otherwise gross profit minus expenses
                    // doesn't add up to this figure.
                    pl.inventoryLosses > 0.005
                    ? `After ${money(pl.inventoryLosses)} stock losses`
                    : pl.netMargin !== null
                      ? `${pct(pl.netMargin)} margin`
                      : undefined
              }
              tone={pl.netProfit === null || !canSeeExpenses ? undefined : pl.netProfit >= 0 ? "good" : "bad"}
            />
            <Kpi
              label="Expenses"
              value={canSeeExpenses ? money(pl.expenses) : "Hidden"}
              delta={canSeeExpenses && plPrev ? change(pl.expenses, plPrev.expenses) : null}
              goodWhenUp={false}
              hint={canSeeExpenses ? "Approved only" : "Needs expense access"}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            <div className="space-y-4 lg:col-span-3">
              <TrendCard
                points={trend.data ?? []}
                loading={trend.isLoading}
                bucket={bucket}
                showExpenses={canSeeExpenses}
              />
              {findings.length > 0 && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle>What stands out</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="divide-y divide-border">
                      {findings.map((f, i) => (
                        <li key={i} className="flex gap-3 py-3 text-sm">
                          <FindingIcon tone={f.tone} />
                          <span className="leading-relaxed">{f.text}</span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}
            </div>

            <div className="space-y-4 lg:col-span-2">
              <Statement summary={current.data} pl={pl} canSeeExpenses={canSeeExpenses} />
              {canSeeExpenses && current.data.expenses_by_category.length > 0 && (
                <ExpenseBreakdown rows={current.data.expenses_by_category} total={pl.expenses} />
              )}
              <Link href="/reports/profitability" className="block">
                <Card className="transition-colors hover:bg-accent/40">
                  <CardContent className="flex items-center gap-3 p-4">
                    <PackageSearch className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">Product profit</p>
                      <p className="text-xs text-muted-foreground">
                        Best and worst performers, slow movers and dead stock
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  </CardContent>
                </Card>
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** Without expense access the expense line reads zero; never let that pass as net profit. */
function withExpenseAccess(pl: ProfitAndLoss, canSee: boolean): ProfitAndLoss {
  return canSee ? pl : { ...pl, netProfit: null, netMargin: null };
}

/* ── Data quality ──────────────────────────────────────────────────────── */

function DataQuality({ summary, pl }: { summary: FinancialSummary; pl: ProfitAndLoss }) {
  const missingShare = 1 - pl.costCoverage;
  const estimated = pl.estimatedCostShare >= 0.005;
  // Estimated costs are a footnote, not a fault: nothing needs doing, and the
  // share falls by itself as new sales record their own cost. So on its own
  // it reads as a quiet note; the amber box is for things to act on.
  const estimatedNote = `${pct(pl.estimatedCostShare, 0)} of these sales use today's cost price, because their cost wasn't saved when they were sold. Their profit is an estimate, and is accurate unless that cost has changed since. Nothing needs doing.`;
  if (missingShare < 0.005 && summary.losses_missing_cost === 0) {
    return estimated ? (
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {estimatedNote}
      </p>
    ) : null;
  }
  return (
    <div className="rounded-lg border border-warning/30 bg-warning-subtle p-4">
      <div className="flex gap-3">
        <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
        <div className="min-w-0 space-y-1.5 text-sm">
          {missingShare >= 0.005 && (
            <>
              <p className="font-semibold text-foreground">
                Profit is known for {pct(pl.costCoverage, 0)} of sales in this period
              </p>
              <p className="text-muted-foreground">
                {summary.products_missing_cost_sold} product
                {summary.products_missing_cost_sold === 1 ? "" : "s"} sold here ha
                {summary.products_missing_cost_sold === 1 ? "s" : "ve"} no cost price, so{" "}
                {money(summary.revenue_cost_missing)} of sales can&apos;t be costed. Profit
                figures below cover only the costed {money(pl.costedSales)}.{" "}
                {summary.active_products_missing_cost} of your {summary.active_products} active
                products need a cost price.
              </p>
            </>
          )}
          {estimated && <p className="text-muted-foreground">{estimatedNote}</p>}
          {summary.losses_missing_cost > 0 && (
            <p className="text-muted-foreground">
              {summary.losses_missing_cost} stock loss
              {summary.losses_missing_cost === 1 ? "" : "es"} couldn&apos;t be valued because the
              product has no cost price.
            </p>
          )}
          {missingShare >= 0.005 && (
            <Button asChild size="sm" variant="outline" className="mt-2">
              <Link href="/products?cost=missing">Add cost prices</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── KPI tile ──────────────────────────────────────────────────────────── */

function Kpi({
  label,
  value,
  delta,
  goodWhenUp,
  hint,
  tone,
}: {
  label: string;
  value: string;
  delta: number | null;
  goodWhenUp: boolean;
  hint?: string;
  tone?: "good" | "bad";
}) {
  const up = delta !== null && delta > 0.0005;
  const down = delta !== null && delta < -0.0005;
  const good = (up && goodWhenUp) || (down && !goodWhenUp);
  const bad = (down && goodWhenUp) || (up && !goodWhenUp);
  return (
    <Card>
      <CardContent className="p-4">
        <p className="type-label text-muted-foreground">{label}</p>
        <p
          className={cn(
            "mt-2 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl",
            tone === "bad" && "text-destructive"
          )}
        >
          {value}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          {delta !== null && (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-semibold",
                good && "text-success",
                bad && "text-destructive",
                !good && !bad && "text-muted-foreground"
              )}
            >
              {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : down ? <ArrowDownRight className="h-3.5 w-3.5" /> : null}
              {pct(Math.abs(delta), 0)}
            </span>
          )}
          {hint && <span className="text-muted-foreground">{hint}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

/* ── Profit and loss statement ─────────────────────────────────────────── */

function Statement({
  summary,
  pl,
  canSeeExpenses,
}: {
  summary: FinancialSummary;
  pl: ProfitAndLoss;
  canSeeExpenses: boolean;
}) {
  const partial = pl.costCoverage < 0.995;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Profit and loss</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        <Row label="Gross sales" value={money(pl.grossSales)} />
        <Row label="Discounts" value={money(-pl.discounts)} muted />
        <Row
          label={`Refunds${summary.refund_count ? ` (${summary.refund_count})` : ""}`}
          value={money(-pl.refunds)}
          muted
        />
        <Row label="Net sales" value={money(pl.netSales)} strong rule />
        {partial && (
          <Row label="of which costed" value={money(pl.costedSales)} muted indent />
        )}
        <Row label="Cost of goods sold" value={money(-pl.cogs)} muted />
        <Row
          label={partial ? "Gross profit (costed)" : "Gross profit"}
          value={money(pl.grossProfit)}
          strong
          rule
          trailing={pl.grossMargin !== null ? pct(pl.grossMargin) : undefined}
        />
        <Row
          label="Stock losses"
          value={money(-pl.inventoryLosses)}
          muted
          href={pl.inventoryLosses > 0.005 ? "/inventory/history?losses=1" : undefined}
        />
        <Row
          label="Operating expenses"
          value={canSeeExpenses ? money(-pl.expenses) : "Hidden"}
          muted
        />
        <Row
          label="Net profit"
          value={
            !canSeeExpenses
              ? "Hidden"
              : pl.netProfit !== null
              ? money(pl.netProfit)
              : "Unknown"
          }
          strong
          rule
          trailing={pl.netMargin !== null ? pct(pl.netMargin) : undefined}
        />
        {canSeeExpenses && pl.netProfit === null && (
          <p className="pt-1 text-xs text-muted-foreground">
            On costed sales only, net profit would be {money(pl.netProfitOnCosted)}.
          </p>
        )}

        <div className="space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
          <p>Tax collected {money(summary.tax_collected)}, owed rather than earned, not counted.</p>
          {Number(summary.stock_found) > 0 && (
            <p>
              Stock-takes found {money(summary.stock_found)} more stock than recorded (at cost).
              Often opening counts, so not counted as profit.
            </p>
          )}
          {canSeeExpenses && summary.expenses_pending_count > 0 && (
            <p>
              {summary.expenses_pending_count} expense
              {summary.expenses_pending_count === 1 ? "" : "s"} awaiting approval (
              {money(summary.expenses_pending_amount)}) not counted.
            </p>
          )}
          {canSeeExpenses && summary.expenses_org_wide_excluded > 0 && (
            <p>
              Business-wide expenses of {money(summary.expenses_org_wide_excluded)} aren&apos;t
              assigned to this branch. See All branches.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function Row({
  label,
  value,
  strong,
  muted,
  rule,
  indent,
  trailing,
  href,
}: {
  /** Where the figure comes from, so it can be checked. */
  href?: string;
  label: string;
  value: string;
  strong?: boolean;
  muted?: boolean;
  rule?: boolean;
  indent?: boolean;
  trailing?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-3 py-1",
        rule && "mt-1 border-t border-border pt-2",
        indent && "pl-4"
      )}
    >
      <span className={cn("min-w-0", strong ? "font-semibold" : "text-muted-foreground", indent && "text-xs")}>
        {label}
        {href && (
          <Link href={href} className="ml-2 text-xs font-medium text-foreground underline">
            See them
          </Link>
        )}
      </span>
      <span className="flex shrink-0 items-baseline gap-2">
        {trailing && <span className="text-xs text-muted-foreground">{trailing}</span>}
        <span
          className={cn(
            "tabular-nums",
            strong ? "font-semibold" : muted ? "text-foreground/80" : "",
            indent && "text-xs"
          )}
        >
          {value}
        </span>
      </span>
    </div>
  );
}

/* ── Expenses by category ─────────────────────────────────────────────── */

function ExpenseBreakdown({
  rows,
  total,
}: {
  rows: { category: string; amount: number }[];
  total: number;
}) {
  const max = Math.max(...rows.map((r) => Number(r.amount)), 1);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Expenses by category</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.slice(0, 8).map((r) => (
          <div key={r.category} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate">{r.category}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {money(Number(r.amount))}
                {total > 0 && (
                  <span className="ml-1.5 text-xs">{pct(Number(r.amount) / total, 0)}</span>
                )}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-secondary">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.max((Number(r.amount) / max) * 100, 2)}%`,
                  background: "var(--chart-1)",
                }}
              />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/* ── Trend chart ───────────────────────────────────────────────────────── */

/** SVG attributes can't read CSS variables, so resolve the tokens at runtime. */
function useChartColors() {
  const [colors, setColors] = useState({ c1: "#46781f", c2: "#1d5fa8", c3: "#c0532c" });
  useEffect(() => {
    const read = () => {
      const s = getComputedStyle(document.documentElement);
      setColors({
        c1: s.getPropertyValue("--chart-1").trim() || "#46781f",
        c2: s.getPropertyValue("--chart-2").trim() || "#1d5fa8",
        c3: s.getPropertyValue("--chart-3").trim() || "#c0532c",
      });
    };
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return colors;
}

function TrendCard({
  points,
  loading,
  bucket,
  showExpenses,
}: {
  points: TrendPoint[];
  loading: boolean;
  bucket: "day" | "week" | "month";
  showExpenses: boolean;
}) {
  const colors = useChartColors();
  const [asTable, setAsTable] = useState(false);
  const data = points.map((p) => ({
    ...p,
    net_sales: Number(p.net_sales),
    gross_profit: Number(p.costed_sales) !== 0 || Number(p.cogs) !== 0 ? Number(p.gross_profit) : null,
    net_profit: showExpenses && p.net_profit !== null ? Number(p.net_profit) : null,
  }));
  const hasProfit = data.some((d) => d.gross_profit !== null);
  const hasNet = data.some((d) => d.net_profit !== null);
  const anyMissing = points.some((p) => Number(p.revenue_missing_cost) > 0);
  const label = (iso: string) => {
    const d = new Date(iso);
    if (bucket === "month") return d.toLocaleDateString("en-GH", { month: "short", year: "2-digit" });
    return d.toLocaleDateString("en-GH", { day: "numeric", month: "short" });
  };

  const series = [
    { key: "net_sales", name: "Net sales", color: colors.c1, dash: undefined, show: true },
    { key: "gross_profit", name: anyMissing ? "Gross profit (costed)" : "Gross profit", color: colors.c2, dash: "6 4", show: hasProfit },
    { key: "net_profit", name: "Net profit", color: colors.c3, dash: undefined, show: hasNet },
  ].filter((s) => s.show);

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-2">
        <div>
          <CardTitle>Trend</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">By {bucket}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setAsTable((t) => !t)}>
          {asTable ? "Show chart" : "Show table"}
        </Button>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : asTable ? (
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left">
                  <th className="type-label py-2 text-muted-foreground">Period</th>
                  {series.map((s) => (
                    <th key={s.key} className="type-label py-2 text-right text-muted-foreground">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.map((d) => (
                  <tr key={d.bucket}>
                    <td className="py-2">{label(d.bucket)}</td>
                    {series.map((s) => (
                      <td key={s.key} className="py-2 text-right tabular-nums">
                        {money((d as Record<string, unknown>)[s.key] as number | null)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <>
            {/* Legend — identity is never colour alone: name + line style. */}
            <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {series.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1.5">
                  <svg width="18" height="6" aria-hidden>
                    <line
                      x1="0"
                      y1="3"
                      x2="18"
                      y2="3"
                      stroke={s.color}
                      strokeWidth="2"
                      strokeDasharray={s.dash}
                      strokeLinecap="round"
                    />
                  </svg>
                  {s.name}
                </span>
              ))}
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="bucket"
                    tickFormatter={label}
                    tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={16}
                  />
                  <YAxis
                    tickFormatter={compactMoney}
                    tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                    tickLine={false}
                    axisLine={false}
                    width={48}
                  />
                  <RechartsTooltip
                    cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
                    content={({ active, payload, label: l }) =>
                      active && payload?.length ? (
                        <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-sm">
                          <p className="mb-1 font-semibold text-foreground">{label(String(l))}</p>
                          {payload.map((p) => (
                            <p key={String(p.dataKey)} className="flex justify-between gap-4 text-muted-foreground">
                              <span>{p.name}</span>
                              <span className="tabular-nums text-foreground">{money(p.value as number)}</span>
                            </p>
                          ))}
                        </div>
                      ) : null
                    }
                  />
                  {series.map((s) => (
                    <Line
                      key={s.key}
                      type="monotone"
                      dataKey={s.key}
                      name={s.name}
                      stroke={s.color}
                      strokeWidth={2}
                      strokeDasharray={s.dash}
                      dot={false}
                      activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            {!hasNet && showExpenses && (
              <p className="mt-2 text-xs text-muted-foreground">
                Net profit appears for periods where every sale has a cost price.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/* ── Findings ──────────────────────────────────────────────────────────── */

type Finding = { tone: "good" | "bad" | "info"; text: string };

function FindingIcon({ tone }: { tone: Finding["tone"] }) {
  if (tone === "good") return <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-success" />;
  if (tone === "bad") return <ArrowDownRight className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />;
  return <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" />;
}

/**
 * Plain-language observations, each computed from the figures above and only
 * stated when the data supports it (enough sales, a previous period to
 * compare with, costs known). No advice that the numbers can't back.
 */
function buildFindings(
  s: FinancialSummary,
  pl: ProfitAndLoss,
  sPrev: FinancialSummary | null,
  plPrev: ProfitAndLoss | null,
  days: number,
  canSeeExpenses: boolean
): Finding[] {
  const out: Finding[] = [];

  if (plPrev && sPrev && sPrev.orders > 0) {
    const c = change(pl.netSales, plPrev.netSales);
    if (c !== null && Math.abs(c) >= 0.05) {
      out.push({
        tone: c > 0 ? "good" : "bad",
        text: `Net sales ${c > 0 ? "rose" : "fell"} ${pct(Math.abs(c), 0)} to ${money(pl.netSales)}, against ${money(plPrev.netSales)} in the previous ${days} days.`,
      });
    }
    const aov = s.orders > 0 ? pl.netSales / s.orders : 0;
    const aovPrev = sPrev.orders > 0 ? plPrev.netSales / sPrev.orders : 0;
    const ca = change(aov, aovPrev);
    if (ca !== null && Math.abs(ca) >= 0.1) {
      out.push({
        tone: ca > 0 ? "good" : "bad",
        text: `The average sale ${ca > 0 ? "grew" : "shrank"} from ${money(aovPrev)} to ${money(aov)}.`,
      });
    }
    if (
      pl.grossMargin !== null &&
      plPrev.grossMargin !== null &&
      pl.costCoverage >= 0.5 &&
      plPrev.costCoverage >= 0.5 &&
      Math.abs(pl.grossMargin - plPrev.grossMargin) >= 0.03
    ) {
      out.push({
        tone: pl.grossMargin > plPrev.grossMargin ? "good" : "bad",
        text: `Gross margin moved from ${pct(plPrev.grossMargin)} to ${pct(pl.grossMargin)} on costed sales.`,
      });
    }
    if (canSeeExpenses) {
      const ce = change(pl.expenses, plPrev.expenses);
      if (ce !== null && Math.abs(ce) >= 0.15 && Math.abs(pl.expenses - plPrev.expenses) >= 50) {
        out.push({
          tone: ce > 0 ? "bad" : "good",
          text: `Expenses ${ce > 0 ? "rose" : "fell"} ${pct(Math.abs(ce), 0)} to ${money(pl.expenses)}.`,
        });
      }
    }
  }

  if (pl.grossSales > 0 && pl.discounts / pl.grossSales >= 0.05) {
    out.push({
      tone: "info",
      text: `Discounts took ${pct(pl.discounts / pl.grossSales)} of gross sales (${money(pl.discounts)}).`,
    });
  }
  if (pl.refunds > 0 && pl.grossSales > 0) {
    out.push({
      tone: pl.refunds / pl.grossSales >= 0.03 ? "bad" : "info",
      text: `Refunds came to ${money(pl.refunds)} across ${s.refund_count} refund${s.refund_count === 1 ? "" : "s"}, ${pct(pl.refunds / pl.grossSales)} of gross sales.`,
    });
  }
  if (canSeeExpenses && pl.netSales > 0 && pl.expenses > 0) {
    out.push({
      tone: "info",
      text: `Every GH₵ 100 of net sales carried GH₵ ${((pl.expenses / pl.netSales) * 100).toFixed(2)} of expenses.`,
    });
  }
  if (pl.inventoryLosses > 0.005) {
    out.push({
      tone: "bad",
      text: `Stock losses (damage, theft and stock-take shortfalls) cost ${money(pl.inventoryLosses)} at cost price.`,
    });
  }
  if (pl.costCoverage < 0.995) {
    out.push({
      tone: "info",
      text: `Add cost prices to the ${s.products_missing_cost_sold} product${s.products_missing_cost_sold === 1 ? "" : "s"} sold without one to see profit on the remaining ${pct(1 - pl.costCoverage, 0)} of sales.`,
    });
  }
  return out;
}
