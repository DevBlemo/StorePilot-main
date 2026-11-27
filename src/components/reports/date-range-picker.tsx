"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type DateRange = { from: string; to: string };

// Far enough back to predate any record the platform could hold, while still
// rendering as a normal date in the pickers if the user looks at it.
const ALL_TIME_FROM = "2000-01-01";

function getDateRange(days: number | "all"): DateRange {
  const to = new Date();
  if (days === "all") {
    return { from: ALL_TIME_FROM, to: to.toISOString().split("T")[0] };
  }
  const from = new Date();
  from.setDate(from.getDate() - days);
  return {
    from: from.toISOString().split("T")[0],
    to: to.toISOString().split("T")[0],
  };
}

function iso(d: Date): string {
  return d.toISOString().split("T")[0];
}

/** First day of the current month → today. */
function getThisMonthRange(): DateRange {
  const now = new Date();
  return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
}

/** The whole previous calendar month. */
function getLastMonthRange(): DateRange {
  const now = new Date();
  return {
    from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
    to: iso(new Date(now.getFullYear(), now.getMonth(), 0)),
  };
}

const presets: { label: string; range: () => DateRange }[] = [
  { label: "Today", range: () => getDateRange(0) },
  { label: "7 days", range: () => getDateRange(7) },
  { label: "30 days", range: () => getDateRange(30) },
  { label: "This month", range: getThisMonthRange },
  { label: "Last month", range: getLastMonthRange },
  { label: "90 days", range: () => getDateRange(90) },
  { label: "All time", range: () => getDateRange("all") },
];

interface DateRangePickerProps {
  value: DateRange;
  onChange: (range: DateRange) => void;
}

export function DateRangePicker({ value, onChange }: DateRangePickerProps) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      {/* On phones the presets are one swipeable row and the dates share the
          next one; from sm up both groups dissolve into the wrapping row. */}
      <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] sm:contents">
      {presets.map((preset) => {
        const range = preset.range();
        const isActive = value.from === range.from && value.to === range.to;
        return (
          <Button
            key={preset.label}
            variant={isActive ? "default" : "outline"}
            size="sm"
            className="shrink-0"
            onClick={() => onChange(range)}
          >
            {preset.label}
          </Button>
        );
      })}
      </div>
      <div className="flex items-center gap-2 sm:contents">
      <Input
        type="date"
        value={value.from}
        onChange={(e) => onChange({ ...value, from: e.target.value })}
        className="h-9 min-w-0 flex-1 sm:w-36 sm:flex-none"
      />
      <span className="text-xs text-muted-foreground">to</span>
      <Input
        type="date"
        value={value.to}
        onChange={(e) => onChange({ ...value, to: e.target.value })}
        className="h-9 min-w-0 flex-1 sm:w-36 sm:flex-none"
      />
      </div>
    </div>
  );
}

export { getDateRange, getThisMonthRange, getLastMonthRange };
