"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import { ChevronRight, Loader2, Users } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ExportCsvButton } from "@/components/reports/export-csv-button";
import type { DateRange } from "@/components/reports/date-range-picker";
import type { StaffStockRow } from "@/hooks/use-stock-movement";
import { money } from "@/lib/reports/money";
import { toCsv } from "@/lib/utils/csv";
import { cn } from "@/lib/utils/cn";
import { qty, who } from "./shared";

/**
 * What each person did in the period: what they sold, and every action that
 * takes stock or money back out of the books (cancellations, refunds,
 * corrections, deletions, losses, changes by hand). These are normal in
 * small numbers; one person with far more than the others is worth a look.
 */
export function StaffTab({
  range,
  query,
  onShowPerson,
}: {
  range: DateRange;
  query: UseQueryResult<StaffStockRow[], Error>;
  onShowPerson: (userId: string) => void;
}) {
  const { data, isLoading, error } = query;
  const rows = data ?? [];

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (error) {
    return <p className="py-16 text-center text-sm text-destructive">Couldn&apos;t load the figures. {error.message}</p>;
  }
  if (rows.length === 0) {
    return <EmptyState icon={<Users />} title="No activity" description="Nobody sold or changed stock in this period." />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Cancellations, refunds and losses are normal in small numbers. One person with far more than the others is
          worth a look. Tap a person to see everything they did.
        </p>
        <ExportCsvButton
          filename={`staff-stock-activity-${range.from}-to-${range.to}.csv`}
          getCsv={() =>
            toCsv(
              rows.map((r) => ({ ...r, name: who(r.user_name, r.user_id) })),
              [
                { key: "name", header: "Person" },
                { key: "user_role", header: "Role" },
                { key: "sales_count", header: "Sales" },
                { key: "units_sold", header: "Units sold" },
                { key: "sales_value", header: "Sales value" },
                { key: "discounts_given", header: "Discounts given" },
                { key: "cancelled_count", header: "Sales cancelled" },
                { key: "cancelled_value", header: "Value cancelled" },
                { key: "refund_count", header: "Refunds" },
                { key: "refund_value", header: "Value refunded" },
                { key: "edited_count", header: "Sales corrected" },
                { key: "edited_reduction", header: "Taken off by corrections" },
                { key: "deleted_sales", header: "Sales deleted" },
                { key: "loss_units", header: "Units recorded lost" },
                { key: "loss_value", header: "Losses at cost" },
                { key: "removed_units", header: "Units removed by hand" },
                { key: "added_units", header: "Units added to stock" },
                { key: "unrecorded_count", header: "Stock changes with no record" },
                { key: "late_entries", header: "Entries made late" },
              ]
            )
          }
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map((r) => {
          const checks: { label: string; value: string; level: "high" | "medium" }[] = [];
          if (r.unrecorded_count) checks.push({ label: "Stock changed with no record", value: String(r.unrecorded_count), level: "high" });
          if (r.deleted_sales) checks.push({ label: "Sales deleted", value: String(r.deleted_sales), level: "high" });
          if (r.edited_count)
            checks.push({
              label: "Sales corrected",
              value: r.edited_reduction ? `${r.edited_count} · ${money(-r.edited_reduction)}` : String(r.edited_count),
              level: r.edited_reduction ? "high" : "medium",
            });
          if (r.cancelled_count)
            checks.push({ label: "Sales cancelled", value: `${r.cancelled_count} · ${money(r.cancelled_value)}`, level: "medium" });
          if (r.refund_count) checks.push({ label: "Refunds given", value: `${r.refund_count} · ${money(r.refund_value)}`, level: "medium" });
          if (r.loss_units)
            checks.push({
              label: "Recorded as lost",
              value: `${qty(r.loss_units)} units${r.loss_value ? ` · ${money(r.loss_value)}` : ""}`,
              level: "medium",
            });
          if (r.removed_units) checks.push({ label: "Stock removed by hand", value: `${qty(r.removed_units)} units`, level: "medium" });
          if (r.late_entries) checks.push({ label: "Entries made on a later day", value: String(r.late_entries), level: "medium" });

          return (
            <Card key={r.user_id ?? "system"}>
              <CardContent className="space-y-3 p-4">
                <button
                  type="button"
                  disabled={!r.user_id}
                  onClick={() => r.user_id && onShowPerson(r.user_id)}
                  className="flex w-full items-center gap-2 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{who(r.user_name, r.user_id)}</span>
                    {r.user_role && <span className="block text-xs capitalize text-muted-foreground">{r.user_role}</span>}
                  </span>
                  {r.user_id && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                </button>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <Stat label="Sales" value={String(r.sales_count)} />
                  <Stat label="Units sold" value={qty(r.units_sold)} />
                  <Stat label="Sales value" value={money(r.sales_value)} />
                </div>

                {(r.discounts_given > 0 || r.added_units > 0) && (
                  <p className="text-xs text-muted-foreground">
                    {r.discounts_given > 0 && `${money(r.discounts_given)} in discounts given`}
                    {r.discounts_given > 0 && r.added_units > 0 && " · "}
                    {r.added_units > 0 && `${qty(r.added_units)} units added to stock (deliveries, counts, returns)`}
                  </p>
                )}

                {checks.length > 0 ? (
                  <ul className="space-y-1">
                    {checks.map((c) => (
                      <li
                        key={c.label}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-sm",
                          c.level === "high" ? "bg-danger-subtle text-destructive" : "bg-warning-subtle"
                        )}
                      >
                        <span>{c.label}</span>
                        <span className="shrink-0 font-semibold tabular-nums">{c.value}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-success">No cancellations, refunds, losses or changes by hand.</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-secondary/60 px-2 py-2">
      <p className="truncate text-sm font-semibold tabular-nums">{value}</p>
      <p className="truncate text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}
