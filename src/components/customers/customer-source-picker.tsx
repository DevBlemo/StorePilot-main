"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils/cn";
import {
  CUSTOMER_SOURCES,
  customerSourceLabel,
  isKnownCustomerSource,
} from "@/constants/customer-sources";

/**
 * "How did they find you?" — one tap on a chip. "Other" opens a field for a
 * channel the list doesn't have; channels the shop has typed before come
 * back as chips of their own, so they're one tap next time too.
 *
 * Optional by design: nothing is preselected, because a default would
 * quietly fill the shop's figures with whatever the default was.
 */
export function CustomerSourcePicker({
  value,
  onChange,
  customSources = [],
  disabled,
  className,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  /** Free-text sources already used by this shop, offered as chips. */
  customSources?: string[];
  disabled?: boolean;
  className?: string;
}) {
  const [otherOpen, setOtherOpen] = useState(
    !!value && !isKnownCustomerSource(value) && !customSources.includes(value)
  );

  const extras = useMemo(
    () =>
      Array.from(new Set(customSources.filter((s) => s && !isKnownCustomerSource(s))))
        .sort((a, b) => a.localeCompare(b))
        .slice(0, 12),
    [customSources]
  );

  const chip = (key: string, label: string) => {
    const on = value === key && !otherOpen;
    return (
      <button
        key={key}
        type="button"
        disabled={disabled}
        aria-pressed={on}
        onClick={() => {
          setOtherOpen(false);
          // Tapping the selected chip again clears it.
          onChange(on ? null : key);
        }}
        className={cn(
          "h-8 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-50",
          on
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-background text-foreground hover:border-primary/60"
        )}
      >
        {label}
      </button>
    );
  };

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap gap-1.5">
        {CUSTOMER_SOURCES.map((s) => chip(s.value, s.label))}
        {extras.map((s) => chip(s, customerSourceLabel(s) ?? s))}
        <button
          type="button"
          disabled={disabled}
          aria-pressed={otherOpen}
          onClick={() => {
            setOtherOpen((o) => !o);
            if (!otherOpen) onChange(null);
          }}
          className={cn(
            "h-8 rounded-full border border-dashed px-3 text-xs font-medium transition-colors disabled:opacity-50",
            otherOpen
              ? "border-primary text-primary"
              : "border-border text-muted-foreground hover:text-foreground"
          )}
        >
          + Other
        </button>
      </div>
      {otherOpen && (
        <input
          autoFocus
          disabled={disabled}
          maxLength={40}
          value={value && !isKnownCustomerSource(value) ? value : ""}
          onChange={(e) => onChange(e.target.value.trimStart() || null)}
          placeholder="e.g. Church, Telegram, Tonaton…"
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus:border-primary"
        />
      )}
    </div>
  );
}
