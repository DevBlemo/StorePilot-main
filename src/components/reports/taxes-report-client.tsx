"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Landmark, TrendingUp, RotateCcw, Info } from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DateRangePicker,
  getDateRange,
  type DateRange,
} from "@/components/reports/date-range-picker";
import { StatCard } from "@/components/reports/stat-card";
import { ExportCsvButton } from "@/components/reports/export-csv-button";
import { useTaxesReport } from "@/hooks/use-sales-reports";
import { toCsv } from "@/lib/utils/csv";

const rateLabel = (rate: number) =>
  rate === 0 ? "No tax" : `${(rate * 100).toFixed(1)}%`;

export function TaxesReportClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(30));
  const { data, isLoading } = useTaxesReport(range.from, range.to);

  const totals = data?.totals;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/reports"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="min-w-[12rem] flex-1">
          <h1 className="text-xl font-bold sm:text-2xl">Taxes</h1>
          <p className="text-sm text-muted-foreground">VAT collected across the period</p>
        </div>
        <ExportCsvButton
          filename={`taxes-by-rate-${range.from}-${range.to}.csv`}
          disabled={!data?.by_rate?.length}
          getCsv={() =>
            toCsv(
              (data?.by_rate ?? []).map((r) => ({
                tax_rate_pct: (r.tax_rate * 100).toFixed(1),
                net_sales: r.net_sales,
                tax_collected: r.tax_collected,
                units: r.units,
              })),
              [
                { key: "tax_rate_pct", header: "Tax rate %" },
                { key: "net_sales", header: "Net sales" },
                { key: "tax_collected", header: "Tax collected" },
                { key: "units", header: "Units" },
              ]
            )
          }
        />
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : !totals || totals.order_count === 0 ? (
        <Card><CardContent className="py-16 text-center text-sm text-muted-foreground">No sales in this period</CardContent></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard icon={Landmark} label="Tax collected" value={`GH₵ ${totals.tax_collected.toFixed(2)}`} />
            <StatCard icon={TrendingUp} label="Taxable revenue" value={`GH₵ ${totals.taxable_revenue.toFixed(2)}`} />
            <StatCard icon={TrendingUp} label="Non-taxable revenue" value={`GH₵ ${totals.non_taxable_revenue.toFixed(2)}`} />
            <StatCard
              icon={RotateCcw}
              label="Tax on refunded orders"
              value={`GH₵ ${totals.refunded_order_tax.toFixed(2)}`}
              valueClassName={totals.refunded_order_tax > 0 ? "text-destructive" : undefined}
            />
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Tax Collected Over Time</CardTitle></CardHeader>
            <CardContent>
              <div className="h-56 sm:h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data?.by_day ?? []}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="day" tick={{ fontSize: 10 }} tickFormatter={(d) => d.slice(5)} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v) => [`GH₵ ${Number(v).toFixed(2)}`, "Tax"]} />
                  <Line type="monotone" dataKey="tax_collected" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">By Tax Rate</CardTitle></CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[24rem] text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="pb-2 pr-4">Rate</th>
                      <th className="pb-2 pr-4 text-right">Net sales</th>
                      <th className="pb-2 pr-4 text-right">Tax collected</th>
                      <th className="pb-2 text-right">Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.by_rate ?? []).map((r) => (
                      <tr key={r.tax_rate} className="border-b last:border-0">
                        <td className="py-2 pr-4 font-medium">{rateLabel(r.tax_rate)}</td>
                        <td className="py-2 pr-4 text-right">GH₵ {r.net_sales.toFixed(2)}</td>
                        <td className="py-2 pr-4 text-right">GH₵ {r.tax_collected.toFixed(2)}</td>
                        <td className="py-2 text-right">{r.units}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Rates reflect each product&apos;s current tax rate; historical rate changes aren&apos;t snapshotted.
                Tax amounts themselves are exact.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
