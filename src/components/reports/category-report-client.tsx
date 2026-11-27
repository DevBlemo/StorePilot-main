"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Tags, TrendingUp, Percent, Package } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DateRangePicker,
  getDateRange,
  type DateRange,
} from "@/components/reports/date-range-picker";
import { StatCard } from "@/components/reports/stat-card";
import { ExportCsvButton } from "@/components/reports/export-csv-button";
import { useSalesByCategory } from "@/hooks/use-sales-reports";
import { toCsv } from "@/lib/utils/csv";

export function CategoryReportClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(30));
  const { data: rows, isLoading } = useSalesByCategory(range.from, range.to);

  const totalRevenue = rows?.reduce((s, r) => s + r.revenue, 0) ?? 0;
  const totalProfit = rows?.reduce((s, r) => s + r.profit, 0) ?? 0;
  const avgMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/reports"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="min-w-[12rem] flex-1">
          <h1 className="text-xl font-bold sm:text-2xl">Sales by category</h1>
          <p className="text-sm text-muted-foreground">Revenue, profit, and margin per product category</p>
        </div>
        <ExportCsvButton
          filename={`sales-by-category-${range.from}-${range.to}.csv`}
          disabled={!rows?.length}
          getCsv={() =>
            toCsv(rows ?? [], [
              { key: "category_name", header: "Category" },
              { key: "units", header: "Units" },
              { key: "revenue", header: "Revenue" },
              { key: "cost", header: "Cost" },
              { key: "profit", header: "Profit" },
              { key: "margin_pct", header: "Margin %" },
              { key: "order_count", header: "Orders" },
            ])
          }
        />
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : !rows || rows.length === 0 ? (
        <Card><CardContent className="py-16 text-center text-sm text-muted-foreground">No sales in this period</CardContent></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard icon={TrendingUp} label="Revenue" value={`GH₵ ${totalRevenue.toFixed(2)}`} />
            <StatCard icon={TrendingUp} label="Profit" value={`GH₵ ${totalProfit.toFixed(2)}`} valueClassName={totalProfit < 0 ? "text-destructive" : undefined} />
            <StatCard icon={Percent} label="Avg margin" value={`${avgMargin.toFixed(1)}%`} />
            <StatCard icon={Tags} label="Categories" value={String(rows.length)} />
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Revenue by Category (Top 10)</CardTitle></CardHeader>
            <CardContent>
              <div className="h-64 sm:h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows.slice(0, 10)} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={(v) => `${v.toFixed(0)}`} />
                  <YAxis type="category" dataKey="category_name" tick={{ fontSize: 11 }} width={120} />
                  <Tooltip formatter={(v) => [`GH₵ ${Number(v).toFixed(2)}`, "Revenue"]} />
                  <Bar dataKey="revenue" fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">All Categories</CardTitle></CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="pb-2 pr-4">Category</th>
                      <th className="pb-2 pr-4 text-right">Units</th>
                      <th className="pb-2 pr-4 text-right">Revenue</th>
                      <th className="pb-2 pr-4 text-right">Cost</th>
                      <th className="pb-2 pr-4 text-right">Profit</th>
                      <th className="pb-2 pr-4 text-right">Margin</th>
                      <th className="pb-2 text-right">Orders</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.category_id} className="border-b last:border-0">
                        <td className="py-2 pr-4 font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            <Package className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            {r.category_name}
                          </span>
                        </td>
                        <td className="py-2 pr-4 text-right">{r.units}</td>
                        <td className="py-2 pr-4 text-right">GH₵ {r.revenue.toFixed(2)}</td>
                        <td className="py-2 pr-4 text-right text-muted-foreground">GH₵ {r.cost.toFixed(2)}</td>
                        <td className={`py-2 pr-4 text-right font-medium ${r.profit >= 0 ? "text-success" : "text-destructive"}`}>
                          GH₵ {r.profit.toFixed(2)}
                        </td>
                        <td className="py-2 pr-4 text-right">
                          <Badge variant={r.margin_pct >= 30 ? "success" : r.margin_pct >= 10 ? "warning" : "destructive"}>
                            {r.margin_pct.toFixed(1)}%
                          </Badge>
                        </td>
                        <td className="py-2 text-right">{r.order_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Cost and margin use current product cost prices, not the cost at time of sale.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
