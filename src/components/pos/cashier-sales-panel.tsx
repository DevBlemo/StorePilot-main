"use client";

import {
  Loader2,
  TrendingUp,
  Receipt,
  RotateCcw,
  Package,
  Users,
  Wallet,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils/cn";
import {
  useCashierSales,
  useCashierRecentOrders,
} from "@/hooks/use-cashier-sales";
import { useOpenShift, useShiftSummary } from "@/hooks/use-cash-management";

interface CashierSalesPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cashierId: string;
  cashierName: string;
  branchName: string;
}

/**
 * "How am I doing?" — the cashier's own figures, on the till.
 *
 * A slide-over rather than a strip of cards above the product grid. The
 * terminal's one job is ringing up sales quickly; permanently surrendering a
 * third of the screen to numbers a cashier checks a few times a shift would
 * make the main task slower to serve the secondary one. Opened from the top
 * bar or the cashier menu, dismissed with a tap.
 *
 * Everything is scoped to the signed-in cashier at the current branch, and
 * to TODAY — a cashier checks their own day; earlier periods and the
 * branch-wide view are the back office's job and already exist in Reports.
 */
export function CashierSalesPanel({
  open,
  onOpenChange,
  cashierId,
  cashierName,
  branchName,
}: CashierSalesPanelProps) {
  const { data: summary, isLoading, error } = useCashierSales(cashierId, "today");
  const { data: recent } = useCashierRecentOrders(cashierId);
  const { data: shift } = useOpenShift(cashierId);
  const { data: shiftSummary } = useShiftSummary(shift?.id);

  const money = (n: number) =>
    `GH₵ ${Number(n ?? 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        {/* shrink-0 on the header, min-h-0 + overflow on the body, so the
            body scrolls instead of the browser crushing the header. */}
        <SheetHeader className="shrink-0 space-y-1 border-b p-4 pr-12 text-left sm:p-6 sm:pr-14">
          <SheetTitle className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5" />
            My sales
          </SheetTitle>
          <SheetDescription className="truncate">
            {cashierName} · {branchName} · Today
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 scrollbar-thin sm:p-6">
          {error ? (
            /* Zeroes would read as "you sold nothing today", which is a very
               different statement from "the figures could not be loaded". */
            <div className="rounded-lg border border-destructive/30 bg-danger-subtle p-4 text-sm">
              <p className="font-medium text-destructive">
                Couldn&apos;t load your sales figures
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {error instanceof Error ? error.message : "Please try again."}
              </p>
            </div>
          ) : isLoading && !summary ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              {/* Headline: takings, big enough to read at a glance. */}
              <div className="rounded-lg border bg-card p-4">
                <p className="text-xs text-muted-foreground">
                  Sales &middot; Today
                </p>
                <p className="mt-1 text-3xl font-bold tabular-nums">
                  {money(summary?.total_sales ?? 0)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {summary?.order_count ?? 0} transaction
                  {(summary?.order_count ?? 0) === 1 ? "" : "s"}
                  {(summary?.order_count ?? 0) > 0 && (
                    <> &middot; {money(summary?.avg_order ?? 0)} average</>
                  )}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Stat
                  icon={Receipt}
                  label="Transactions"
                  value={(summary?.order_count ?? 0).toLocaleString()}
                />
                <Stat
                  icon={Package}
                  label="Items sold"
                  value={(summary?.units_sold ?? 0).toLocaleString()}
                />
                <Stat
                  icon={Users}
                  label="Customers served"
                  value={(summary?.customers ?? 0).toLocaleString()}
                  hint="Named customers only"
                />
                <Stat
                  icon={RotateCcw}
                  label="Refunds"
                  value={money(summary?.refund_total ?? 0)}
                  hint={`${summary?.refund_count ?? 0} refunded`}
                  tone={(summary?.refund_count ?? 0) > 0 ? "warn" : undefined}
                />
              </div>

              {/* How the money came in. The figure a cashier reconciles their
                  drawer against, so cash leads. */}
              {(summary?.by_method?.length ?? 0) > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    How it was paid
                  </h3>
                  <div className="space-y-1.5 rounded-lg border bg-card p-3">
                    {summary?.by_method.map((m) => (
                      <div
                        key={m.method}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="flex items-center gap-2 capitalize">
                          <Wallet className="h-3.5 w-3.5 text-muted-foreground" />
                          {m.method.replace(/_/g, " ")}
                          <span className="text-xs text-muted-foreground">
                            ×{m.count}
                          </span>
                        </span>
                        <span className="font-medium tabular-nums">
                          {money(m.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Drawer state, only while a shift is actually open. This is
                  the number that decides whether they can cash up. */}
              {shift && shiftSummary && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Current shift
                  </h3>
                  <div className="space-y-1.5 rounded-lg border bg-card p-3 text-sm">
                    <Row
                      label="Opened"
                      value={new Date(shift.opened_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    />
                    <Row
                      label="Opening float"
                      value={money(Number(shift.opening_cash ?? 0))}
                    />
                    <Separator />
                    <Row
                      label="Expected in drawer"
                      value={money(Number(shiftSummary.expected_cash ?? 0))}
                      strong
                    />
                  </div>
                </section>
              )}

              {/* Today's sales, newest first — "did that last one go
                  through?" is the question it answers. */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Today&apos;s sales
                </h3>
                {!recent || recent.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                    No sales yet today. Your transactions will appear here.
                  </p>
                ) : (
                  <ul className="divide-y rounded-lg border bg-card">
                    {recent.map((o) => (
                      <li
                        key={o.id}
                        className="flex items-start justify-between gap-3 p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {o.customers?.name ?? "Walk-in"}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {o.order_items
                              ?.slice(0, 3)
                              .map(
                                (i) => `${Number(i.quantity)} × ${i.product_name}`
                              )
                              .join(", ") || "No items"}
                            {(o.order_items?.length ?? 0) > 3 &&
                              ` +${(o.order_items?.length ?? 0) - 3} more`}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {new Date(o.created_at).toLocaleString([], {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold tabular-nums">
                            {money(o.total_amount)}
                          </p>
                          {o.status !== "completed" && (
                            <Badge
                              variant={
                                o.status === "refunded" ? "warning" : "secondary"
                              }
                              className="mt-0.5 text-[10px] capitalize"
                            >
                              {o.status}
                            </Badge>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint?: string;
  tone?: "warn";
}) {
  return (
    <div
      className={cn(
        "rounded-lg border bg-card p-3",
        tone === "warn" && "border-warning/40"
      )}
    >
      <div className="flex items-center gap-1.5 text-muted-foreground">
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate text-[11px]">{label}</span>
      </div>
      <p className="mt-1 break-words text-base font-semibold tabular-nums sm:text-lg">{value}</p>
      {hint && (
        <p className="truncate text-[10px] text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", strong && "font-semibold")}>
        {value}
      </span>
    </div>
  );
}
