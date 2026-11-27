"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Award } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DateRangePicker, getDateRange, type DateRange } from "@/components/reports/date-range-picker";
import { useStaffPerformance } from "@/hooks/use-reports";

export function StaffReportClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(30));
  const { data: staff, isLoading } = useStaffPerformance(range.from, range.to);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/reports"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold sm:text-2xl">Staff performance</h1>
          <p className="text-sm text-muted-foreground">Sales performance by cashier</p>
        </div>
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : !staff || staff.length === 0 ? (
        <Card><CardContent className="py-16 text-center text-sm text-muted-foreground">No staff sales data in this period</CardContent></Card>
      ) : (
        <>
          {/* Revenue by staff chart */}
          <Card>
            <CardHeader><CardTitle className="text-base">Revenue by Staff Member</CardTitle></CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={Math.max(200, staff.length * 50)}>
                <BarChart data={staff} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={(v) => `${v.toFixed(0)}`} />
                  <YAxis type="category" dataKey="cashier_name" tick={{ fontSize: 11 }} width={130} />
                  <Tooltip formatter={(v) => [`GH₵ ${Number(v).toFixed(2)}`, "Revenue"]} />
                  <Bar dataKey="totalRevenue" fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          {/* Staff table */}
          <Card>
            <CardHeader><CardTitle className="text-base">Performance Details</CardTitle></CardHeader>
            <CardContent>
              <div className="space-y-3">
                {staff.map((s, idx) => (
                  <div key={s.cashier_id} className="flex items-center gap-3 rounded-lg border p-3 sm:gap-4 sm:p-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-accent text-brand-text font-bold">
                      {idx === 0 ? <Award className="h-5 w-5" /> : idx + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="font-semibold text-sm break-words">{s.cashier_name}</p>
                        {idx === 0 && <Badge variant="success">Top Performer</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">{s.totalOrders} orders</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold">GH₵ {s.totalRevenue.toFixed(2)}</p>
                      <p className="text-xs text-muted-foreground">Avg: GH₵ {s.avgOrderValue.toFixed(2)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
