"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { UseQueryResult } from "@tanstack/react-query";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ExportCsvButton } from "@/components/reports/export-csv-button";
import type { DateRange } from "@/components/reports/date-range-picker";
import type { StockFlag, StockFlagKind } from "@/hooks/use-stock-movement";
import { money } from "@/lib/reports/money";
import { toCsv } from "@/lib/utils/csv";
import { cn } from "@/lib/utils/cn";
import { dateTime, FilterSelect, qty, sameDay, who } from "./shared";
import type { Option } from "./stock-movement-client";

const TITLE: Record<StockFlagKind, string> = {
  unrecorded: "Stock changed with no record",
  records_deleted: "Stock records deleted",
  sales_deleted: "Sales deleted",
  sale_edited: "Completed sale corrected",
  loss: "Stock recorded as lost",
  removed: "Stock removed by hand",
  sale_cancelled: "Sale cancelled",
  refund: "Refund given",
  till_shortfall: "Sold more than the system had",
  late_entry: "Entered late",
};

/** Why each kind matters, in a sentence an owner can act on. */
const WHY: Record<StockFlagKind, string> = {
  unrecorded: "The stock figure moved but nothing says why. Ask who changed it, and count the shelf.",
  records_deleted: "Stock history was removed. Ask who did it and why.",
  sales_deleted: "Deleted sales disappear from the figures. Ask who did it and why.",
  sale_edited: "A sale's total was changed after it was paid. Check the money matches.",
  loss: "Damage, theft or a short count, valued at cost price.",
  removed: "Stock taken off by hand rather than sold. Check the reason holds up.",
  sale_cancelled: "Ringing up a sale and cancelling it after the customer pays is a common way cash goes missing. Check the money for these.",
  refund: "Check each refund went back to a real customer.",
  till_shortfall: "Usually a delivery that was never recorded, or a miscount.",
  late_entry: "Fine when someone forgot. Many of them from one person is worth a look.",
};

const SEVERITY = {
  high: { label: "Serious", icon: AlertOctagon, className: "text-destructive", row: "bg-danger-subtle/40" },
  medium: { label: "Check", icon: AlertTriangle, className: "text-warning", row: "" },
  low: { label: "For information", icon: Info, className: "text-muted-foreground", row: "" },
} as const;

export function FlagsTab({
  range,
  query,
  people,
  onShowProduct,
  onShowPerson,
}: {
  range: DateRange;
  query: UseQueryResult<StockFlag[], Error>;
  people: Option[];
  onShowProduct: (productId: string) => void;
  onShowPerson: (userId: string) => void;
}) {
  const [userId, setUserId] = useState<string | null>(null);
  const [level, setLevel] = useState<string | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const { data, isLoading, error } = query;

  const all = useMemo(() => data ?? [], [data]);
  const list = useMemo(
    () =>
      all.filter(
        (f) =>
          (!userId || f.user_id === userId) &&
          (!level || f.severity === level) &&
          (!kind || f.flag === kind)
      ),
    [all, userId, level, kind]
  );
  const kinds = useMemo(
    () =>
      [...new Set(all.map((f) => f.flag))].map((k) => ({
        id: k,
        label: `${TITLE[k] ?? k} (${all.filter((f) => f.flag === k).length})`,
      })),
    [all]
  );

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (error) {
    return <p className="py-16 text-center text-sm text-destructive">Couldn&apos;t load the checks. {error.message}</p>;
  }
  if (all.length === 0) {
    return (
      <EmptyState
        icon={<CheckCircle2 />}
        title="Nothing needs attention"
        description="No unexplained stock changes, deletions, corrections, cancellations, refunds or losses in this period."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <FilterSelect
          label="How serious"
          allLabel="Everything"
          value={level}
          options={[
            { id: "high", label: "Serious" },
            { id: "medium", label: "Check" },
            { id: "low", label: "For information" },
          ]}
          onChange={setLevel}
        />
        <FilterSelect label="What" allLabel="Every kind" value={kind} options={kinds} onChange={setKind} />
        <FilterSelect label="Done by" allLabel="Everyone" value={userId} options={people} onChange={setUserId} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {list.length} {list.length === 1 ? "item" : "items"}, most serious first. Each one names who did it and
          when.
        </p>
        <ExportCsvButton
          filename={`stock-checks-${range.from}-to-${range.to}.csv`}
          disabled={list.length === 0}
          getCsv={() =>
            toCsv(
              list.map((f) => ({
                severity: SEVERITY[f.severity].label,
                what: TITLE[f.flag] ?? f.flag,
                when: f.occurred_at,
                by: who(f.user_name, f.user_id),
                product: f.product_name ?? "",
                quantity: f.quantity ?? "",
                value: f.value === null ? "" : f.value.toFixed(2),
                detail: f.detail,
                sale: f.order_id ?? "",
              })),
              [
                { key: "severity", header: "How serious" },
                { key: "what", header: "What" },
                { key: "when", header: "When" },
                { key: "by", header: "Done by" },
                { key: "product", header: "Product" },
                { key: "quantity", header: "Quantity" },
                { key: "value", header: "Value" },
                { key: "detail", header: "Detail" },
                { key: "sale", header: "Sale ID" },
              ]
            )
          }
        />
      </div>

      {kind && <p className="rounded-md bg-secondary/60 px-3 py-2 text-sm">{WHY[kind as StockFlagKind]}</p>}

      <Card className="divide-y divide-border overflow-hidden">
        {list.slice(0, 500).map((f, i) => {
          const s = SEVERITY[f.severity];
          const Icon = s.icon;
          return (
            <div key={`${f.flag}-${f.occurred_at}-${i}`} className={cn("flex gap-3 px-3 py-3 sm:px-4", s.row)}>
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", s.className)} />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="text-sm font-semibold">{TITLE[f.flag] ?? f.flag}</p>
                  {f.value !== null && f.value !== 0 && (
                    <p className="text-sm font-semibold tabular-nums">{money(Math.abs(f.value))}</p>
                  )}
                </div>
                <p className="break-words text-sm">
                  {f.product_id && f.product_name && (
                    <button
                      type="button"
                      onClick={() => onShowProduct(f.product_id!)}
                      className="font-medium hover:underline"
                    >
                      {f.product_name}
                    </button>
                  )}
                  {f.product_id && f.product_name && f.quantity !== null && (
                    <span className="tabular-nums"> ({qty(f.quantity, { signed: true })})</span>
                  )}
                  {f.product_id && f.product_name && ": "}
                  {f.detail}
                </p>
                <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                  <span>
                    {dateTime(f.occurred_at)}
                    {f.recorded_at !== f.occurred_at && !sameDay(f.occurred_at, f.recorded_at) &&
                      (f.flag === "late_entry" ? ` · entered ${dateTime(f.recorded_at)}` : ` to ${dateTime(f.recorded_at)}`)}
                  </span>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => f.user_id && onShowPerson(f.user_id)}
                    className={cn(f.user_id && "hover:underline")}
                  >
                    {who(f.user_name, f.user_id)}
                  </button>
                  {f.order_id && f.flag !== "sales_deleted" && (
                    <>
                      <span>·</span>
                      <Link href={`/orders/${f.order_id}`} className="font-medium text-foreground hover:underline">
                        View sale
                      </Link>
                    </>
                  )}
                </p>
              </div>
            </div>
          );
        })}
      </Card>
      {list.length > 500 && (
        <p className="text-center text-xs text-muted-foreground">
          Showing the first 500 of {list.length}. Filter, or export CSV for all of them.
        </p>
      )}
    </div>
  );
}
