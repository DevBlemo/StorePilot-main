"use client";

import Link from "next/link";
import { ArrowLeft, ArrowDownCircle, ArrowUpCircle, Briefcase, Loader2, RotateCcw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  useCashMovements,
  useShiftSummary,
} from "@/hooks/use-cash-management";
import type { CashMovementType } from "@/types/database";

const TYPE_META: Record<CashMovementType, { label: string; icon: typeof ArrowUpCircle; tone: string }> = {
  pay_in: { label: "Cash in", icon: ArrowUpCircle, tone: "text-success" },
  pay_out: { label: "Cash out", icon: ArrowDownCircle, tone: "text-warning" },
  drop: { label: "Drop", icon: Briefcase, tone: "text-info" },
  refund: { label: "Refund", icon: RotateCcw, tone: "text-destructive" },
};

export function ShiftDetailClient({ shiftId }: { shiftId: string }) {
  const { data: summary, isLoading } = useShiftSummary(shiftId);
  const { data: movements } = useCashMovements(shiftId);

  if (isLoading || !summary) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const variance = summary.variance ?? 0;
  const isOpen = !summary.closed_at;

  function formatDateTime(date: string | null) {
    if (!date) return "N/A";
    return new Date(date).toLocaleString("en-GH", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function row(label: string, value: number, tone?: "muted") {
    return (
      <div className="flex justify-between text-sm">
        <span className={tone === "muted" ? "text-muted-foreground" : ""}>{label}</span>
        <span>GH₵ {value.toFixed(2)}</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" className="shrink-0" asChild>
          <Link href="/shifts" aria-label="Back to shifts">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">Shift detail</h1>
          <p className="text-sm text-muted-foreground">
            {formatDateTime(summary.opened_at)} →{" "}
            {summary.closed_at ? formatDateTime(summary.closed_at) : "active"}
          </p>
        </div>
        <Badge
          variant={isOpen ? "warning" : "secondary"}
          className="ml-2 shrink-0"
        >
          {isOpen ? "Open" : "Closed"}
        </Badge>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Wallet className="h-4 w-4" /> Drawer summary
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {row("Opening cash", summary.opening_cash, "muted")}
              {row("Cash sales", summary.sales_cash, "muted")}
              {row("Cash refunds", -summary.refund_cash, "muted")}
              {row("Pay-in", summary.pay_in, "muted")}
              {row("Pay-out", -summary.pay_out, "muted")}
              {row("Drops", -summary.drops, "muted")}
              <Separator />
              <div className="flex justify-between text-sm font-semibold">
                <span>Expected</span>
                <span>GH₵ {summary.expected_cash.toFixed(2)}</span>
              </div>
              {!isOpen && (
                <>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Counted</span>
                    <span>GH₵ {(summary.closing_cash ?? 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-base font-semibold">
                    <span>Variance</span>
                    <span
                      className={
                        Math.abs(variance) < 0.005
                          ? "text-success"
                          : variance > 0
                            ? "text-warning"
                            : "text-destructive"
                      }
                    >
                      {variance >= 0 ? "+" : ""}GH₵ {variance.toFixed(2)}
                    </span>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Cash movements</CardTitle>
            </CardHeader>
            <CardContent>
              {!movements || movements.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">
                  No cash movements recorded for this shift.
                </p>
              ) : (
                <div className="space-y-2">
                  {movements.map((m) => {
                    const meta = TYPE_META[m.type];
                    const Icon = meta.icon;
                    return (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border p-3 sm:flex-nowrap"
                      >
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-muted ${meta.tone}`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2">
                            <span className="text-sm font-medium">
                              {meta.label}
                            </span>
                            <span className="text-sm font-semibold">
                              GH₵ {m.amount.toFixed(2)}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {m.reason}
                            {m.notes && ` · ${m.notes}`}
                          </p>
                        </div>
                        <div className="w-full pl-12 text-xs text-muted-foreground sm:w-auto sm:shrink-0 sm:pl-0 sm:text-right">
                          <p>
                            {m.profiles
                              ? `${m.profiles.first_name} ${m.profiles.last_name}`
                              : "Unknown"}
                          </p>
                          <p>{formatDateTime(m.created_at)}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Orders rung</span>
              <span className="font-medium">{summary.order_count}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
