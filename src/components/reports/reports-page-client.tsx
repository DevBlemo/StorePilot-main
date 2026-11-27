"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ShoppingCart, TrendingUp, Package,
  Loader2, BarChart3, CreditCard, Building2, Layers,
  } from "lucide-react";
import { useAuthStore } from "@/stores/auth-store";
import { CediSign } from "@/components/ui/cedi-sign";
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DateRangePicker, getDateRange, type DateRange,
} from "@/components/reports/date-range-picker";
import {
  useSummaryStats, useSalesTrend, useTopProducts,
  usePaymentBreakdown, usePeakHours, useBranchBreakdown,
} from "@/hooks/use-reports";
import { ExportReportButton } from "@/components/reports/export-report-button";
import { useSupabase } from "@/hooks/use-supabase";
import { businessReportDocument, fetchProfit } from "@/lib/reports/export/business";
import { rangeLabel } from "@/lib/reports/export/types";
import { buildSalesReport, fetchReportOrders, MAX_REPORT_ORDERS } from "@/lib/sales/report/data";

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

export function ReportsPageClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(30));
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const currency = useAuthStore((s) => s.organisation?.settings?.currency ?? "GHS");
  const supabase = useSupabase();

  // Hooks read currentBranch from the store automatically — passing it
  // explicitly here would just duplicate that work.
  const { data: summary, isLoading: summaryLoading } = useSummaryStats(range.from, range.to);
  const { data: trend } = useSalesTrend(range.from, range.to);
  const { data: topProducts } = useTopProducts(range.from, range.to);
  const { data: payments } = usePaymentBreakdown(range.from, range.to);
  const { data: peakHours } = usePeakHours(range.from, range.to);
  // Branch breakdown only fires when in All Branches mode (the hook gates
  // itself via `enabled: currentBranch === null`).
  const { data: branchBreakdown } = useBranchBreakdown(range.from, range.to);

  const totalRevenueAcrossBranches =
    (branchBreakdown ?? []).reduce((sum, b) => sum + b.totalRevenue, 0);

  const scopeIcon = currentBranch ? (
    <Building2 className="h-3 w-3" />
  ) : (
    <Layers className="h-3 w-3" />
  );
  const scopeLabel = currentBranch ? currentBranch.name : "All Branches";

  return (
    <div className="space-y-6">
      {/* Header — the other reports are tabs above (SectionTabs). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-foreground sm:text-2xl">Sales report</h1>
          <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-1.5">
            What you sold, how you were paid, and when
            <span className="inline-flex items-center gap-1 rounded-sm bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground">
              {scopeIcon}
              {scopeLabel}
            </span>
          </p>
        </div>
        <ExportReportButton
          what="business"
          fixedPeriod={rangeLabel(range.from, range.to)}
          build={async () => {
            const branchId = currentBranch?.id ?? null;
            const [{ orders, truncated }, profit] = await Promise.all([
              fetchReportOrders(supabase, {
                ...(branchId ? { branch_id: branchId } : {}),
                date_from: range.from,
                date_to: range.to,
              }),
              fetchProfit(supabase, branchId, range.from, range.to),
            ]);
            if (!orders.length) return null;
            const report = buildSalesReport(orders);
            return {
              doc: businessReportDocument(report, profit, currency),
              period: rangeLabel(range.from, range.to),
              from: range.from,
              to: range.to,
              summary: `${report.orders.length.toLocaleString()} sales included.`,
              warning: truncated
                ? `Only the newest ${MAX_REPORT_ORDERS.toLocaleString()} sales are included. Narrow the dates for the rest.`
                : undefined,
            };
          }}
        />
      </div>

      {/* Date Range */}
      <DateRangePicker value={range} onChange={setRange} />

      {/* Summary Cards */}
      {summaryLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : summary ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="type-label text-muted-foreground">Total revenue</p>
                <CediSign className="h-5 w-5 shrink-0 text-muted-foreground" />
              </div>
              <p className="text-xl font-semibold tracking-tight break-words sm:text-2xl">GH₵ {summary.totalRevenue.toFixed(2)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="type-label text-muted-foreground">Orders</p>
                <ShoppingCart className="h-5 w-5 shrink-0 text-muted-foreground" />
              </div>
              <p className="text-xl font-semibold tracking-tight break-words sm:text-2xl">{summary.totalOrders}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="type-label text-muted-foreground">Avg order value</p>
                <TrendingUp className="h-5 w-5 shrink-0 text-muted-foreground" />
              </div>
              <p className="text-xl font-semibold tracking-tight break-words sm:text-2xl">GH₵ {summary.avgOrderValue.toFixed(2)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="type-label text-muted-foreground">Items sold</p>
                <Package className="h-5 w-5 shrink-0 text-muted-foreground" />
              </div>
              <p className="text-xl font-semibold tracking-tight break-words sm:text-2xl">{summary.totalItemsSold}</p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Charts Row 1: Sales Trend + Top Products */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-7">
        {/* Sales Trend Line Chart */}
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle className="text-base">Sales Trend</CardTitle>
          </CardHeader>
          <CardContent>
            {trend && trend.length > 0 ? (
              <div className="h-56 sm:h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 10 }}
                    tickFormatter={(d) => new Date(d).toLocaleDateString("en-GH", { month: "short", day: "numeric" })}
                  />
                  <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => `${v}`} />
                  <Tooltip
                    formatter={(value) => [`GH₵ ${Number(value).toFixed(2)}`, "Revenue"]}
                    labelFormatter={(label) => new Date(label).toLocaleDateString("en-GH", { month: "long", day: "numeric", year: "numeric" })}
                  />
                  <Line type="monotone" dataKey="revenue" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex items-center justify-center h-64 text-sm text-muted-foreground">
                No sales data for this period
              </div>
            )}
          </CardContent>
        </Card>

        {/* Top Products */}
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">Top Products</CardTitle>
          </CardHeader>
          <CardContent>
            {topProducts && topProducts.length > 0 ? (
              <div className="space-y-3">
                {topProducts.slice(0, 8).map((product, idx) => (
                  <div key={product.product_id} className="flex items-center gap-3">
                    <span className="text-xs font-bold text-muted-foreground w-5">{idx + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{product.product_name}</p>
                      <p className="text-xs text-muted-foreground">{product.totalQty} sold</p>
                    </div>
                    <span className="text-sm font-semibold shrink-0">
                      GH₵ {product.totalRevenue.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center justify-center h-48 text-sm text-muted-foreground">
                No product sales yet
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* By Branch — only visible when scoped to All Branches. Helps the
          Owner see at a glance which locations are pulling their weight. */}
      {currentBranch === null && branchBreakdown && branchBreakdown.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Layers className="h-4 w-4" />
              By Branch
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {branchBreakdown.map((b) => {
                const share =
                  totalRevenueAcrossBranches > 0
                    ? (b.totalRevenue / totalRevenueAcrossBranches) * 100
                    : 0;
                return (
                  <div key={b.branch_id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="font-medium truncate">{b.branch_name}</span>
                        <span className="hidden text-xs text-muted-foreground shrink-0 sm:inline">
                          · {b.totalOrders} order{b.totalOrders === 1 ? "" : "s"}
                          · avg GH₵ {b.avgOrderValue.toFixed(2)}
                        </span>
                      </div>
                      <span className="font-semibold shrink-0">
                        GH₵ {b.totalRevenue.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground sm:hidden">
                      {b.totalOrders} order{b.totalOrders === 1 ? "" : "s"} · avg GH₵ {b.avgOrderValue.toFixed(2)}
                    </p>
                    <div className="h-2 w-full rounded-sm bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${Math.max(2, share)}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-muted-foreground text-right">
                      {share.toFixed(1)}% of total
                    </p>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Charts Row 2: Payment Breakdown + Peak Hours */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Payment Breakdown Pie Chart */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <CreditCard className="h-4 w-4" /> Payment Methods
            </CardTitle>
          </CardHeader>
          <CardContent>
            {payments && payments.length > 0 ? (
              <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
                <div className="h-[200px] w-full sm:w-1/2 sm:shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={payments}
                      dataKey="total"
                      nameKey="method"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      innerRadius={40}
                    >
                      {payments.map((_, idx) => (
                        <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value) => `GH₵ ${Number(value).toFixed(2)}`} />
                  </PieChart>
                </ResponsiveContainer>
                </div>
                <div className="w-full min-w-0 space-y-2 sm:w-auto">
                  {payments.map((p, idx) => (
                    <div key={p.method} className="flex items-center gap-2">
                      <div
                        className="h-3 w-3 rounded-sm shrink-0"
                        style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                      />
                      <span className="text-sm capitalize">{p.method}</span>
                      <span className="text-sm font-semibold ml-auto shrink-0">
                        GH₵ {p.total.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center h-48 text-sm text-muted-foreground">
                No payment data yet
              </div>
            )}
          </CardContent>
        </Card>

        {/* Peak Hours Bar Chart */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <BarChart3 className="h-4 w-4" /> Peak Sales Hours
            </CardTitle>
          </CardHeader>
          <CardContent>
            {peakHours && peakHours.some((h) => h.orders > 0) ? (
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={peakHours}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip
                    formatter={(value, name) =>
                      name === "revenue" ? [`GH₵ ${Number(value).toFixed(2)}`, "Revenue"] : [value, "Orders"]
                    }
                  />
                  <Bar dataKey="orders" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-48 text-sm text-muted-foreground">
                No hourly data yet
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Additional stats — drill through to the dedicated views */}
      {summary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Link href={`/orders?status=refunded&from=${range.from}&to=${range.to}`}>
            <Card className="transition-colors hover:bg-accent/40">
              <CardContent className="p-4 text-center sm:p-6">
                <p className="text-lg font-bold text-destructive">GH₵ {summary.totalRefunds.toFixed(2)}</p>
                <p className="text-xs text-muted-foreground">Refunds</p>
              </CardContent>
            </Card>
          </Link>
          <Link href="/reports/discounts">
            <Card className="transition-colors hover:bg-accent/40">
              <CardContent className="p-4 text-center sm:p-6">
                <p className="text-lg font-bold">GH₵ {summary.totalDiscount.toFixed(2)}</p>
                <p className="text-xs text-muted-foreground">Discounts Given</p>
              </CardContent>
            </Card>
          </Link>
          <Link href="/reports/taxes">
            <Card className="transition-colors hover:bg-accent/40">
              <CardContent className="p-4 text-center sm:p-6">
                <p className="text-lg font-bold">GH₵ {summary.totalTax.toFixed(2)}</p>
                <p className="text-xs text-muted-foreground">Tax Collected</p>
              </CardContent>
            </Card>
          </Link>
        </div>
      )}
    </div>
  );
}
