"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, CreditCard, TrendingUp, RotateCcw, Hash } from "lucide-react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DateRangePicker,
  getDateRange,
  type DateRange,
} from "@/components/reports/date-range-picker";
import { StatCard } from "@/components/reports/stat-card";
import { ExportCsvButton } from "@/components/reports/export-csv-button";
import { useSalesByPayment } from "@/hooks/use-sales-reports";
import { toCsv } from "@/lib/utils/csv";

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

const prettyMethod = (m: string) =>
  m.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export function PaymentReportClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(30));
  const { data, isLoading } = useSalesByPayment(range.from, range.to);

  const methods = data?.methods ?? [];
  const totals = data?.totals;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/reports"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="min-w-[12rem] flex-1">
          <h1 className="text-xl font-bold sm:text-2xl">Payment methods</h1>
          <p className="text-sm text-muted-foreground">Collected, refunded, and net amounts per payment method</p>
        </div>
        <ExportCsvButton
          filename={`sales-by-payment-${range.from}-${range.to}.csv`}
          disabled={!methods.length}
          getCsv={() =>
            toCsv(methods, [
              { key: "method", header: "Method" },
              { key: "gross", header: "Gross" },
              { key: "refunded", header: "Refunded" },
              { key: "net", header: "Net" },
              { key: "transaction_count", header: "Transactions" },
              { key: "refund_count", header: "Refunds" },
            ])
          }
        />
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : !methods.length ? (
        <Card><CardContent className="py-16 text-center text-sm text-muted-foreground">No payments in this period</CardContent></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard icon={TrendingUp} label="Gross collected" value={`GH₵ ${(totals?.gross ?? 0).toFixed(2)}`} />
            <StatCard icon={RotateCcw} label="Refunded" value={`GH₵ ${(totals?.refunded ?? 0).toFixed(2)}`} valueClassName={(totals?.refunded ?? 0) > 0 ? "text-destructive" : undefined} />
            <StatCard icon={CreditCard} label="Net" value={`GH₵ ${(totals?.net ?? 0).toFixed(2)}`} />
            <StatCard icon={Hash} label="Transactions" value={String(totals?.transaction_count ?? 0)} />
          </div>

          {(data?.owing?.total ?? 0) > 0 && (
            <Link
              href="/orders?status=owing"
              className="flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning-subtle px-4 py-3 text-sm transition-colors hover:bg-warning-subtle/70"
            >
              <span>
                Customers still owe{" "}
                <span className="font-semibold">GH₵ {data!.owing!.total.toFixed(2)}</span> on{" "}
                {data!.owing!.order_count} part-paid{" "}
                {data!.owing!.order_count === 1 ? "sale" : "sales"}. It counts here when it&apos;s paid.
              </span>
              <span className="shrink-0 font-medium text-warning">View</span>
            </Link>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base">Net by Method</CardTitle></CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="h-[220px] w-full sm:w-3/5 sm:shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={methods.filter((m) => m.net > 0)}
                        dataKey="net"
                        nameKey="method"
                        innerRadius={50}
                        outerRadius={90}
                        paddingAngle={2}
                      >
                        {methods.filter((m) => m.net > 0).map((m, i) => (
                          <Cell key={m.method} fill={COLORS[i % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v, name) => [`GH₵ ${Number(v).toFixed(2)}`, prettyMethod(String(name))]} />
                    </PieChart>
                  </ResponsiveContainer>
                  </div>
                  <div className="w-full min-w-0 space-y-2 sm:flex-1">
                    {methods.map((m, i) => (
                      <Link
                        key={m.method}
                        href={`/orders?payment=${m.method}&from=${range.from}&to=${range.to}`}
                        className="flex items-center gap-2 rounded px-1 py-1.5 text-sm hover:bg-muted sm:py-0.5"
                      >
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                        <span className="min-w-0 flex-1 truncate">{prettyMethod(m.method)}</span>
                        <span className="shrink-0 font-medium">GH₵ {m.net.toFixed(2)}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Breakdown</CardTitle></CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[32rem] text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground">
                        <th className="pb-2 pr-4">Method</th>
                        <th className="pb-2 pr-4 text-right">Gross</th>
                        <th className="pb-2 pr-4 text-right">Refunded</th>
                        <th className="pb-2 pr-4 text-right">Net</th>
                        <th className="pb-2 pr-4 text-right">Txns</th>
                        <th className="pb-2 text-right">Refunds</th>
                      </tr>
                    </thead>
                    <tbody>
                      {methods.map((m) => (
                        <tr key={m.method} className="border-b last:border-0">
                          <td className="py-2 pr-4">
                            <Link
                              href={`/orders?payment=${m.method}&from=${range.from}&to=${range.to}`}
                              className="font-medium text-primary hover:underline"
                            >
                              {prettyMethod(m.method)}
                            </Link>
                          </td>
                          <td className="py-2 pr-4 text-right">GH₵ {m.gross.toFixed(2)}</td>
                          <td className={`py-2 pr-4 text-right ${m.refunded > 0 ? "text-destructive" : "text-muted-foreground"}`}>
                            GH₵ {m.refunded.toFixed(2)}
                          </td>
                          <td className="py-2 pr-4 text-right font-medium">GH₵ {m.net.toFixed(2)}</td>
                          <td className="py-2 pr-4 text-right">{m.transaction_count}</td>
                          <td className="py-2 text-right">{m.refund_count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  Refunds count toward the original sale&apos;s date, not the day the refund was issued.
                </p>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
