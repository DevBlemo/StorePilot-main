"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, BadgePercent, Hash, Percent, Info } from "lucide-react";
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
import { useDiscountsReport } from "@/hooks/use-sales-reports";
import { toCsv } from "@/lib/utils/csv";

/** Fill days with no discounts so the line doesn't skip dates. */
function fillDays(
  from: string,
  to: string,
  byDay: { day: string; discount_total: number }[]
) {
  // An "All time" range starts decades back — filling every empty day from
  // there would put thousands of zero points on the chart. Start the fill at
  // the first day that actually has data instead.
  const firstData = byDay.reduce<string | null>(
    (min, d) => (min === null || d.day < min ? d.day : min),
    null
  );
  if (firstData && firstData > from) from = firstData;
  if (!firstData) {
    // No data at all: an unbounded range has nothing sensible to fill.
    const spanDays =
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000;
    if (spanDays > 366) return [];
  }
  const map = new Map(byDay.map((d) => [d.day, d.discount_total]));
  const out: { day: string; discount_total: number }[] = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end) {
    const key = cursor.toISOString().split("T")[0];
    out.push({ day: key, discount_total: map.get(key) ?? 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

export function DiscountsReportClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(30));
  const { data, isLoading } = useDiscountsReport(range.from, range.to);

  const totals = data?.totals;
  const series = useMemo(
    () => fillDays(range.from, range.to, data?.by_day ?? []),
    [range.from, range.to, data?.by_day]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/reports"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="min-w-[12rem] flex-1">
          <h1 className="text-xl font-bold sm:text-2xl">Discounts</h1>
          <p className="text-sm text-muted-foreground">Where and how discounts are being given</p>
        </div>
        <ExportCsvButton
          filename={`discounts-by-cashier-${range.from}-${range.to}.csv`}
          disabled={!data?.by_cashier?.length}
          getCsv={() =>
            toCsv(data?.by_cashier ?? [], [
              { key: "cashier_name", header: "Cashier" },
              { key: "discount_total", header: "Discounts given" },
              { key: "discounted_orders", header: "Discounted orders" },
              { key: "total_orders", header: "Total orders" },
            ])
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
            <StatCard icon={BadgePercent} label="Discounts given" value={`GH₵ ${totals.discount_total.toFixed(2)}`} />
            <StatCard icon={Hash} label="Discounted orders" value={`${totals.discounted_order_count} of ${totals.order_count}`} />
            <StatCard icon={Percent} label="Of gross sales" value={`${totals.discount_pct_of_gross.toFixed(2)}%`} />
            <StatCard icon={BadgePercent} label="Avg discount" value={`GH₵ ${totals.avg_discount.toFixed(2)}`} />
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Discounts Over Time</CardTitle></CardHeader>
            <CardContent>
              <div className="h-56 sm:h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="day" tick={{ fontSize: 10 }} tickFormatter={(d) => d.slice(5)} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v) => [`GH₵ ${Number(v).toFixed(2)}`, "Discounts"]} />
                  <Line type="monotone" dataKey="discount_total" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base">By Cashier</CardTitle></CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                <table className="w-full min-w-[24rem] text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="pb-2 pr-4">Cashier</th>
                      <th className="pb-2 pr-4 text-right">Discounts</th>
                      <th className="pb-2 pr-4 text-right">Disc. orders</th>
                      <th className="pb-2 text-right">Total orders</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.by_cashier ?? []).map((c) => (
                      <tr key={c.cashier_id} className="border-b last:border-0">
                        <td className="py-2 pr-4 font-medium">{c.cashier_name}</td>
                        <td className="py-2 pr-4 text-right">GH₵ {c.discount_total.toFixed(2)}</td>
                        <td className="py-2 pr-4 text-right">{c.discounted_orders}</td>
                        <td className="py-2 text-right">{c.total_orders}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Top Discounted Orders</CardTitle></CardHeader>
              <CardContent>
                {!data?.top_orders?.length ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No discounted orders in this period</p>
                ) : (
                  <div className="space-y-1">
                    {data.top_orders.map((o) => (
                      <Link
                        key={o.id}
                        href={`/orders/${o.id}`}
                        className="flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm hover:bg-muted sm:py-1.5"
                      >
                        <span className="min-w-0 truncate text-muted-foreground">
                          {new Date(o.created_at).toLocaleDateString("en-GH", { day: "numeric", month: "short" })}
                          <span className="mx-1.5">·</span>
                          {o.cashier_name}
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="font-medium text-destructive">−GH₵ {o.discount_amount.toFixed(2)}</span>
                          <span className="block text-xs text-muted-foreground sm:ml-2 sm:inline sm:text-sm">of GH₵ {o.total_amount.toFixed(2)}</span>
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Discounts can&apos;t be broken down by promotion. Orders don&apos;t record which promotion applied.
          </p>
        </>
      )}
    </div>
  );
}
