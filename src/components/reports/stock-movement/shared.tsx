"use client";

import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils/cn";
import { KIND_LABEL, KIND_TONE, type MovementKind } from "@/lib/stock-movement/kinds";

/** A quantity, signed when asked: +4, −2, 0. Whole numbers stay whole. */
export function qty(n: number | null | undefined, opts?: { signed?: boolean }): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const abs = Math.abs(n);
  const text = Number.isInteger(abs)
    ? abs.toLocaleString()
    : abs.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (n < 0) return `−${text}`;
  return `${opts?.signed && n > 0 ? "+" : ""}${text}`;
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GH", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-GH", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** The same calendar day where the device is? */
export function sameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/** A person's name, or what to call a change nobody signed. */
export function who(name: string | null, id: string | null): string {
  if (name) return name;
  return id ? "Someone outside this business (support)" : "System or support";
}

export function KindBadge({ kind }: { kind: MovementKind }) {
  const tone = KIND_TONE[kind] ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm px-1.5 py-0.5 text-xs font-semibold",
        tone === "in" && "bg-success-subtle text-success",
        tone === "out" && "bg-secondary text-foreground",
        tone === "warn" && "bg-warning-subtle text-warning",
        tone === "danger" && "bg-danger-subtle text-destructive",
        tone === "neutral" && "bg-secondary text-muted-foreground"
      )}
    >
      {KIND_LABEL[kind] ?? kind}
    </span>
  );
}

export function Tile({
  label,
  value,
  hint,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  tone?: "warn" | "danger";
  onClick?: () => void;
}) {
  const body = (
    <CardContent className="p-4">
      <p className="type-label text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-2 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl",
          tone === "warn" && "text-warning",
          tone === "danger" && "text-destructive"
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </CardContent>
  );
  return (
    <Card className={cn(onClick && "cursor-pointer transition-colors hover:bg-accent/40")}>
      {onClick ? (
        <button type="button" onClick={onClick} className="block w-full text-left">
          {body}
        </button>
      ) : (
        body
      )}
    </Card>
  );
}

/** A plain table in a card that scrolls sideways on a phone. */
export function TableCard({
  minWidth = 640,
  head,
  children,
}: {
  minWidth?: number;
  head: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm" style={{ minWidth }}>
          <thead className="bg-secondary/60">{head}</thead>
          <tbody className="divide-y divide-border">{children}</tbody>
        </table>
      </div>
    </Card>
  );
}

export function Th({ children, right, className }: { children: ReactNode; right?: boolean; className?: string }) {
  return (
    <th
      className={cn(
        "type-label whitespace-nowrap px-3 py-2.5 text-muted-foreground",
        right ? "text-right" : "text-left",
        className
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, right, className }: { children: ReactNode; right?: boolean; className?: string }) {
  return (
    <td className={cn("px-3 py-2.5 tabular-nums", right && "text-right", className)}>{children}</td>
  );
}

/** A movement figure: blank when nothing moved, red when it is a loss. */
export function Move({ n, bad, signed }: { n: number; bad?: boolean; signed?: boolean }) {
  if (!n) return <span className="text-muted-foreground/50">–</span>;
  return <span className={cn(bad && "font-semibold text-destructive")}>{qty(n, { signed })}</span>;
}

const ALL = "__all__";

/** A labelled dropdown whose first choice is "everything". */
export function FilterSelect({
  label,
  allLabel,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  allLabel: string;
  value: string | null;
  options: { id: string; label: string }[];
  onChange: (value: string | null) => void;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <p className="type-label text-muted-foreground">{label}</p>
      <Select value={value ?? ALL} onValueChange={(v) => onChange(v === ALL ? null : v)}>
        <SelectTrigger className="h-9">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{allLabel}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
