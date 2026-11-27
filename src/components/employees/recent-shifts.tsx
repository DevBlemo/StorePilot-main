"use client";

import { Clock, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCashierShifts } from "@/hooks/use-shifts";

interface RecentShiftsProps {
  cashierId: string;
}

export function RecentShifts({ cashierId }: RecentShiftsProps) {
  const { data: shifts, isLoading } = useCashierShifts(cashierId);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Recent Shifts</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : !shifts || shifts.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">
            No shifts logged yet. They appear once the cashier signs in at
            the POS terminal with their PIN.
          </p>
        ) : (
          <div className="space-y-2">
            {shifts.map((s) => {
              const opened = new Date(s.opened_at);
              const closed = s.closed_at ? new Date(s.closed_at) : null;
              const duration = formatDuration(opened, closed);
              const isOpen = !s.closed_at;
              return (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-lg border p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <p className="text-sm font-medium">
                        {opened.toLocaleString("en-GH", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                      {isOpen && (
                        <Badge variant="success" className="text-[10px]">
                          Active
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {duration} · {s.order_count}{" "}
                      {s.order_count === 1 ? "order" : "orders"}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold">
                      GH₵ {s.total_revenue.toFixed(2)}
                    </p>
                    <p className="text-[10px] text-muted-foreground">revenue</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function formatDuration(start: Date, end: Date | null): string {
  const ms = (end ?? new Date()).getTime() - start.getTime();
  const minutes = Math.max(0, Math.floor(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
