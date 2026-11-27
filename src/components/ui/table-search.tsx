"use client";

import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";

/**
 * Search box for a table.
 *
 * One field, no column picker: the point is that a user types whatever they
 * remember about a record — a name, the last digits of a phone, an amount, a
 * status — without first deciding which column holds it.
 */
export function TableSearch({
  value,
  onChange,
  placeholder = "Search…",
  /** Rows currently matching, shown once a query is typed. */
  resultCount,
  isStale = false,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  resultCount?: number;
  isStale?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5 sm:flex-row sm:items-center", className)}>
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          role="searchbox"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="pl-9 pr-9"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {value && resultCount !== undefined && (
        <p
          className={cn(
            "shrink-0 text-xs text-muted-foreground transition-opacity sm:w-32 sm:text-right",
            isStale && "opacity-50"
          )}
          aria-live="polite"
        >
          {resultCount.toLocaleString()} match{resultCount === 1 ? "" : "es"}
        </p>
      )}
    </div>
  );
}
