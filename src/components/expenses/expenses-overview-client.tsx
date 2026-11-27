"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ClipboardCheck,
  Layers,
  Lightbulb,
  Loader2,
  Plus,
  Receipt,
  Tags,
  TrendingDown,
  TrendingUp,
  Wallet,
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
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DateRangePicker,
  getThisMonthRange,
  type DateRange,
} from "@/components/reports/date-range-picker";
import { ExpenseFormDialog } from "@/components/expenses/expense-form-dialog";
import { BudgetProgress } from "@/components/expenses/budget-progress";
import {
  useBudgetUtilization,
  useExpenseBreakdown,
  useExpenseSummary,
  useExpenseTrend,
} from "@/hooks/use-expenses";
import { usePermissions } from "@/hooks/use-permissions";
import { useSupabase } from "@/hooks/use-supabase";
import { ExportReportButton } from "@/components/reports/export-report-button";
import { rangeLabel } from "@/lib/reports/export/types";
import {
  expensesReportDocument,
  fetchReportBudgets,
  fetchReportExpenses,
  MAX_REPORT_EXPENSES,
} from "@/lib/expenses/report";
import { useAuthStore } from "@/stores/auth-store";
import { formatMoney } from "@/lib/expenses/shared";
import { cn } from "@/lib/utils/cn";

// Same token the sales report charts use, so it follows the theme. Single-series
// only — never used to tell two series apart.
const LINE_COLOR = "var(--chart-1)";
const BAR_COLOR = "var(--chart-1)";

function rangeDays(range: DateRange): number {
  const from = new Date(`${range.from}T00:00:00`);
  const to = new Date(`${range.to}T00:00:00`);
  return Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000) + 1);
}

function shortDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-GH", {
    day: "numeric",
    month: "short",
  });
}

function compactMoney(n: number): string {
  return `GH₵ ${Intl.NumberFormat("en-GH", { notation: "compact" }).format(n)}`;
}

export function ExpensesOverviewClient() {
  const { hasBo } = usePermissions();
  const branch = useAuthStore((s) => s.currentBranch);
  const supabase = useSupabase();

  const [range, setRange] = useState<DateRange>(() => getThisMonthRange());
  const days = rangeDays(range);
  const autoBucket = days <= 45 ? "day" : days <= 180 ? "week" : "month";
  const [bucketChoice, setBucketChoice] = useState<"auto" | "day" | "week" | "month">(
    "auto"
  );
  const bucket = bucketChoice === "auto" ? autoBucket : bucketChoice;

  const [formOpen, setFormOpen] = useState(false);

  const summary = useExpenseSummary(range.from, range.to);
  const trend = useExpenseTrend(range.from, range.to, bucket);
  const byCategory = useExpenseBreakdown(range.from, range.to, "category");
  const byBranch = useExpenseBreakdown(range.from, range.to, "branch");
  const budgets = useBudgetUtilization();

  const s = summary.data;
  const total = s?.total ?? 0;
  const prevTotal = s?.prev_total ?? 0;
  const deltaPct =
    prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null;

  const categoryRows = useMemo(() => {
    const rows = byCategory.data ?? [];
    if (rows.length <= 8) return rows;
    const top = rows.slice(0, 7);
    const rest = rows.slice(7);
    return [
      ...top,
      {
        key_id: "other",
        label: "Everything else",
        total: rest.reduce((sum, r) => sum + r.total, 0),
        count: rest.reduce((sum, r) => sum + r.count, 0),
      },
    ];
  }, [byCategory.data]);

  const branchRows = useMemo(() => byBranch.data ?? [], [byBranch.data]);
  const budgetRows = budgets.data ?? [];
  const alertBudgets = useMemo(
    () => (budgets.data ?? []).filter((b) => b.pct_used >= 75),
    [budgets.data]
  );

  const insights = useMemo(() => {
    const items: string[] = [];
    if (deltaPct !== null && Math.abs(deltaPct) >= 5) {
      items.push(
        deltaPct > 0
          ? `Spending is up ${deltaPct.toFixed(1)}% compared with the previous period.`
          : `Spending is down ${Math.abs(deltaPct).toFixed(1)}% compared with the previous period.`
      );
    }
    const top = categoryRows[0];
    if (top && total > 0) {
      const share = (top.total / total) * 100;
      if (share >= 20) {
        items.push(
          `${top.label} makes up ${share.toFixed(0)}% of spending this period.`
        );
      }
    }
    if (!branch && branchRows.length > 1) {
      items.push(`${branchRows[0].label} recorded the highest expenses this period.`);
    }
    for (const b of alertBudgets.slice(0, 2)) {
      const scope = b.category_name ?? "overall spending";
      items.push(
        b.pct_used >= 100
          ? `The ${scope} budget has been exceeded (${b.pct_used.toFixed(0)}% used).`
          : `You've used ${b.pct_used.toFixed(0)}% of the ${scope} budget.`
      );
    }
    return items.slice(0, 4);
  }, [deltaPct, categoryRows, total, branch, branchRows, alertBudgets]);

  const isEmpty =
    !summary.isLoading &&
    total === 0 &&
    (s?.pending_count ?? 0) === 0 &&
    prevTotal === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Expenses</h1>
          <p className="text-sm text-muted-foreground">
            See how much the business is spending and where the money goes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportReportButton
            what="expenses"
            fixedPeriod={rangeLabel(range.from, range.to)}
            build={async () => {
              const [{ rows, truncated }, budgetRows] = await Promise.all([
                fetchReportExpenses(supabase, branch?.id ?? null, {
                  date_from: range.from,
                  date_to: range.to,
                }),
                fetchReportBudgets(supabase, branch?.id ?? null),
              ]);
              if (!rows.length) return null;
              return {
                doc: expensesReportDocument(rows, { from: range.from, to: range.to, budgets: budgetRows }),
                period: rangeLabel(range.from, range.to),
                from: range.from,
                to: range.to,
                summary: `${rows.length.toLocaleString()} expenses included.`,
                warning: truncated
                  ? `Only the newest ${MAX_REPORT_EXPENSES.toLocaleString()} expenses are included. Narrow the dates for the rest.`
                  : undefined,
              };
            }}
          />
          {hasBo("manage_expense_budgets") && (
            <Button asChild variant="outline">
              <Link href="/expenses/categories">
                <Tags className="mr-2 h-4 w-4" /> Categories
              </Link>
            </Button>
          )}
          {hasBo("manage_expenses") && (
            <Button
              onClick={() => setFormOpen(true)}
            >
              <Plus className="mr-2 h-4 w-4" /> Add Expense
            </Button>
          )}
        </div>
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {summary.isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : summary.error ? (
        <p className="text-sm text-destructive">
          {summary.error instanceof Error
            ? summary.error.message
            : "Couldn't load expense figures"}
        </p>
      ) : isEmpty ? (
        <EmptyState
          icon={<Receipt />}
          title="No expenses recorded yet"
          description="Record rent, fuel, salaries or anything else the business pays for."
          actions={
            hasBo("manage_expenses") ? (
              <Button onClick={() => setFormOpen(true)}>
                <Plus className="mr-2 h-4 w-4" /> Record your first expense
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* KPI cards */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Link href="/expenses/list">
              <Card className="h-full transition-colors hover:bg-accent/40">
                <CardContent className="p-4 sm:p-6">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="type-label min-w-0 text-muted-foreground">Total spent</p>
                    <Wallet className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                  </div>
                  <p className="break-words text-xl font-semibold tracking-tight sm:text-2xl">{formatMoney(total)}</p>
                  {deltaPct !== null && (
                    <p
                      className={cn(
                        "mt-1 flex items-center gap-1 text-xs font-medium",
                        deltaPct > 0 ? "text-destructive" : "text-success"
                      )}
                    >
                      {deltaPct > 0 ? (
                        <TrendingUp className="h-3.5 w-3.5" />
                      ) : (
                        <TrendingDown className="h-3.5 w-3.5" />
                      )}
                      {deltaPct > 0 ? "+" : ""}
                      {deltaPct.toFixed(1)}% vs previous period
                    </p>
                  )}
                </CardContent>
              </Card>
            </Link>

            <Card>
              <CardContent className="p-4 sm:p-6">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="type-label min-w-0 text-muted-foreground">Average per day</p>
                  <CalendarDays className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                </div>
                <p className="break-words text-xl font-semibold tracking-tight sm:text-2xl">{formatMoney(s?.avg_daily ?? 0)}</p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 sm:p-6">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="type-label min-w-0 text-muted-foreground">Largest expense</p>
                  <Layers className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                </div>
                <p className="break-words text-xl font-semibold tracking-tight sm:text-2xl">
                  {s?.largest ? formatMoney(s.largest.amount) : "—"}
                </p>
                {s?.largest && (
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {s.largest.description}
                  </p>
                )}
              </CardContent>
            </Card>

            <Link href="/expenses/approvals">
              <Card className="h-full transition-colors hover:bg-accent/40">
                <CardContent className="p-4 sm:p-6">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="type-label min-w-0 text-muted-foreground">Awaiting approval</p>
                    <ClipboardCheck className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                  </div>
                  <p className="break-words text-xl font-semibold tracking-tight sm:text-2xl">{s?.pending_count ?? 0}</p>
                  {s?.pending_total ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatMoney(s.pending_total)}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            </Link>
          </div>

          {/* Insights */}
          {insights.length > 0 && (
            <Card>
              <CardContent className="space-y-2 p-4 sm:p-6">
                {insights.map((insight) => (
                  <p
                    key={insight}
                    className="flex items-start gap-2 text-sm text-foreground"
                  >
                    <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    {insight}
                  </p>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Budgets snapshot */}
          {budgetRows.length > 0 && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-2 sm:p-6 sm:pb-2">
                <CardTitle className="text-base">Budgets</CardTitle>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/expenses/budgets">Manage budgets</Link>
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                {budgetRows.slice(0, 3).map((b) => (
                  <BudgetProgress key={b.id} budget={b} />
                ))}
              </CardContent>
            </Card>
          )}

          {/* Trend */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-2 sm:p-6 sm:pb-2">
              <CardTitle className="text-base">Spending over time</CardTitle>
              <Select
                value={bucketChoice}
                onValueChange={(v) => setBucketChoice(v as typeof bucketChoice)}
              >
                <SelectTrigger className="h-8 w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto</SelectItem>
                  <SelectItem value="day">Daily</SelectItem>
                  <SelectItem value="week">Weekly</SelectItem>
                  <SelectItem value="month">Monthly</SelectItem>
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent>
              {trend.isLoading ? (
                <div className="flex h-64 items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : !trend.data?.length ? (
                <p className="py-16 text-center text-sm text-muted-foreground">
                  No spending in this period yet.
                </p>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend.data} margin={{ top: 8, right: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="bucket"
                        tickFormatter={shortDay}
                        tick={{ fontSize: 12 }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={compactMoney}
                        tick={{ fontSize: 12 }}
                        tickLine={false}
                        axisLine={false}
                        width={80}
                      />
                      <RechartsTooltip
                        formatter={(value) => [formatMoney(Number(value)), "Spent"]}
                        labelFormatter={(label) => shortDay(String(label))}
                      />
                      <Line
                        type="monotone"
                        dataKey="total"
                        stroke={LINE_COLOR}
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Where the money goes */}
          <div
            className={cn(
              "grid grid-cols-1 gap-6",
              !branch && branchRows.length > 1 && "lg:grid-cols-2"
            )}
          >
            <Card>
              <CardHeader className="p-4 pb-2 sm:p-6 sm:pb-2">
                <CardTitle className="text-base">Where the money goes</CardTitle>
              </CardHeader>
              <CardContent>
                {byCategory.isLoading ? (
                  <div className="flex h-40 items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  </div>
                ) : !categoryRows.length ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    Nothing recorded in this period yet.
                  </p>
                ) : (
                  <BreakdownBars rows={categoryRows} total={total} />
                )}
              </CardContent>
            </Card>

            {!branch && branchRows.length > 1 && (
              <Card>
                <CardHeader className="p-4 pb-2 sm:p-6 sm:pb-2">
                  <CardTitle className="text-base">Spending by branch</CardTitle>
                </CardHeader>
                <CardContent>
                  <BreakdownBars rows={branchRows} total={total} />
                </CardContent>
              </Card>
            )}
          </div>
        </>
      )}

      <ExpenseFormDialog open={formOpen} onOpenChange={setFormOpen} />
    </div>
  );
}

/**
 * Sorted magnitude bars: identity lives in the row label, size in bar length
 * and the printed amount — colour carries no meaning, so one brand hue is
 * enough (and colour-vision safe by construction).
 */
function BreakdownBars({
  rows,
  total,
}: {
  rows: { key_id: string; label: string; total: number; count: number }[];
  total: number;
}) {
  const max = rows[0]?.total ?? 0;
  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const pct = total > 0 ? (row.total / total) * 100 : 0;
        return (
          <div key={row.key_id}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <p className="truncate font-medium text-foreground">{row.label}</p>
              <p className="shrink-0 tabular-nums text-foreground">
                {formatMoney(row.total)}
                <span className="ml-1.5 text-xs text-muted-foreground">
                  {pct.toFixed(1)}%
                </span>
              </p>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${max > 0 ? Math.max((row.total / max) * 100, 2) : 0}%`,
                  backgroundColor: BAR_COLOR,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
