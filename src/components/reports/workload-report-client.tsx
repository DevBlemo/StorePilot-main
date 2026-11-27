"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Clock, Loader2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import {
  DateRangePicker,
  getDateRange,
  type DateRange,
} from "@/components/reports/date-range-picker";
import { cn } from "@/lib/utils/cn";

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function WorkloadReportClient() {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);
  const [range, setRange] = useState<DateRange>(getDateRange(30));

  const { data, isLoading } = useQuery({
    enabled: !!orgId,
    queryKey: ["workload", branch?.id ?? "all", range.from, range.to],
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select("created_at, total_amount, status, branch_id")
        .gte("created_at", range.from)
        .lte("created_at", `${range.to}T23:59:59`)
        .eq("status", "completed")
        .limit(10000);
      if (branch) q = q.eq("branch_id", branch.id);
      const { data: orders, error } = await q;
      if (error) throw error;

      const grid: { orders: number; revenue: number }[][] = Array.from(
        { length: 7 },
        () => HOURS.map(() => ({ orders: 0, revenue: 0 }))
      );

      for (const o of (orders as { created_at: string; total_amount: number }[]) ?? []) {
        const dt = new Date(o.created_at);
        const day = dt.getDay();
        const hour = dt.getHours();
        grid[day][hour].orders += 1;
        grid[day][hour].revenue += Number(o.total_amount ?? 0);
      }

      let max = 0;
      for (const row of grid) {
        for (const c of row) max = Math.max(max, c.orders);
      }

      return { grid, max };
    },
  });

  const { busiestHour, quietestHour, totals } = useMemo(() => {
    if (!data) return { busiestHour: null, quietestHour: null, totals: { orders: 0, revenue: 0 } };
    let busiest: { day: number; hour: number; orders: number; revenue: number } | null = null;
    let totalOrders = 0;
    let totalRevenue = 0;
    const hourlyTotals = HOURS.map(() => 0);
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        const cell = data.grid[d][h];
        totalOrders += cell.orders;
        totalRevenue += cell.revenue;
        hourlyTotals[h] += cell.orders;
        if (!busiest || cell.orders > busiest.orders) {
          busiest = { day: d, hour: h, ...cell };
        }
      }
    }
    let quietestHourIdx = 0;
    for (let h = 1; h < 24; h++) {
      if (hourlyTotals[h] < hourlyTotals[quietestHourIdx]) quietestHourIdx = h;
    }
    return {
      busiestHour: busiest,
      quietestHour: quietestHourIdx,
      totals: { orders: totalOrders, revenue: totalRevenue },
    };
  }, [data]);

  function cellClass(orders: number, max: number) {
    if (max === 0 || orders === 0) return "bg-muted";
    const intensity = orders / max;
    if (intensity > 0.8) return "bg-primary";
    if (intensity > 0.6) return "bg-primary/80";
    if (intensity > 0.4) return "bg-primary/60";
    if (intensity > 0.2) return "bg-primary/40";
    return "bg-primary/20";
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/reports">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold sm:text-2xl">Busiest hours</h1>
            <p className="text-sm text-muted-foreground">
              Plan staffing around when sales actually happen
              {branch ? ` at ${branch.name}` : ""}.
            </p>
          </div>
        </div>
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !data || totals.orders === 0 ? (
        <EmptyState
          icon={<Clock />}
          title="No orders in this window"
          description="No completed orders in the selected window."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <SummaryCard
              label="Total orders"
              value={totals.orders.toLocaleString()}
            />
            <SummaryCard
              label="Total revenue"
              value={`GH₵ ${totals.revenue.toFixed(2)}`}
            />
            <SummaryCard
              label="Busiest hour"
              value={
                busiestHour
                  ? `${DAYS[busiestHour.day]} ${formatHour(busiestHour.hour)}`
                  : "N/A"
              }
            />
            <SummaryCard
              label="Quietest hour"
              value={quietestHour !== null ? formatHour(quietestHour) : "N/A"}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Hour-by-day heatmap</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="text-xs border-separate border-spacing-1">
                  <thead>
                    <tr>
                      <th className="sticky left-0 bg-card text-left text-muted-foreground font-medium pr-2"></th>
                      {HOURS.map((h) => (
                        <th
                          key={h}
                          className="text-center text-[10px] text-muted-foreground font-medium px-1"
                        >
                          {h.toString().padStart(2, "0")}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {DAYS.map((d, day) => (
                      <tr key={d}>
                        <td className="sticky left-0 bg-card pr-2 font-medium text-muted-foreground">
                          {d}
                        </td>
                        {HOURS.map((h) => {
                          const cell = data.grid[day][h];
                          return (
                            <td key={h}>
                              <div
                                title={`${d} ${formatHour(h)} · ${cell.orders} orders · GH₵ ${cell.revenue.toFixed(0)}`}
                                className={cn(
                                  "h-7 w-7 rounded text-center text-[10px] flex items-center justify-center",
                                  cellClass(cell.orders, data.max),
                                  cell.orders > data.max * 0.5
                                    ? "text-primary-foreground"
                                    : "text-foreground"
                                )}
                              >
                                {cell.orders > 0 ? cell.orders : ""}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center gap-3 mt-4 text-xs text-muted-foreground">
                <span>Quiet</span>
                <div className="flex gap-1">
                  <div className="h-3 w-3 rounded bg-muted" />
                  <div className="h-3 w-3 rounded bg-primary/20" />
                  <div className="h-3 w-3 rounded bg-primary/40" />
                  <div className="h-3 w-3 rounded bg-primary/60" />
                  <div className="h-3 w-3 rounded bg-primary/80" />
                  <div className="h-3 w-3 rounded bg-primary" />
                </div>
                <span>Busy</span>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4 sm:p-6">
        <p className="type-label text-muted-foreground">{label}</p>
        <p className="mt-1 text-xl font-semibold tracking-tight break-words sm:text-2xl">{value}</p>
      </CardContent>
    </Card>
  );
}

function formatHour(h: number) {
  if (h === 0) return "12am";
  if (h === 12) return "12pm";
  if (h < 12) return `${h}am`;
  return `${h - 12}pm`;
}
