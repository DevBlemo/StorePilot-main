"use client";

import Link from "next/link";
import { Loader2, Wallet, ChevronRight, Building2, Clock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { useBranchShifts } from "@/hooks/use-cash-management";
import { useAuthStore } from "@/stores/auth-store";

export function ShiftsPageClient() {
  const branch = useAuthStore((s) => s.currentBranch);
  const { data: shifts, isLoading, error } = useBranchShifts(branch?.id ?? null);

  function formatDateTime(date: string | null) {
    if (!date) return "N/A";
    return new Date(date).toLocaleString("en-GH", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Shifts</h1>
        <p className="text-sm text-muted-foreground">
          {branch
            ? `Cashier shifts at ${branch.name}. Drill into a shift for cash movements and variance.`
            : "Cashier shifts across all branches."}
        </p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <div className="text-sm text-destructive py-8 text-center">
          {error.message}
        </div>
      ) : !shifts || shifts.length === 0 ? (
        <EmptyState
          icon={<Clock />}
          title="No shifts recorded yet"
        />
      ) : (
        <div className="space-y-2">
          {shifts.map((shift) => {
            const isOpen = !shift.closed_at;
            const variance = shift.variance ?? 0;
            return (
              <Link key={shift.id} href={`/shifts/${shift.id}`}>
                <Card className="transition-colors hover:bg-accent/40">
                  <CardContent className="flex items-center justify-between gap-2 p-3 sm:p-4">
                    <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                        <Wallet className="h-4 w-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold truncate">
                            {shift.profiles
                              ? `${shift.profiles.first_name} ${shift.profiles.last_name}`
                              : "Unknown"}
                          </p>
                          <Badge variant={isOpen ? "warning" : "secondary"}>
                            {isOpen ? "Open" : "Closed"}
                          </Badge>
                          {!branch && shift.branches && (
                            <Badge variant="outline" className="max-w-full gap-1">
                              <Building2 className="h-3 w-3" />
                              <span className="truncate">{shift.branches.name}</span>
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {formatDateTime(shift.opened_at)} →{" "}
                          {shift.closed_at
                            ? formatDateTime(shift.closed_at)
                            : "active now"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                      {!isOpen && shift.closing_cash != null && (
                        <div className="text-right">
                          <p className="text-sm font-semibold">
                            GH₵ {(shift.closing_cash ?? 0).toFixed(2)}
                          </p>
                          <p
                            className={`text-xs ${
                              Math.abs(variance) < 0.005
                                ? "text-success"
                                : variance > 0
                                  ? "text-warning"
                                  : "text-destructive"
                            }`}
                          >
                            {variance >= 0 ? "+" : ""}
                            {variance.toFixed(2)} variance
                          </p>
                        </div>
                      )}
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
