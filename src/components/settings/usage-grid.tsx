"use client";

import { AlertTriangle, Infinity as InfinityIcon } from "lucide-react";
import type { Capability } from "@/types/database";
import type { ResolvedCapability } from "@/lib/capabilities/types";

/**
 * Per-quota usage cards. Reads only from the resolved capability
 * payload — `usage.used` is live (lifetime quotas count from the source
 * tables; rolling quotas read quota_usage). The bar fills proportionally
 * to limit and turns destructive when over.
 */
export function UsageGrid({
  resolutions,
  capabilities,
}: {
  resolutions: ResolvedCapability[];
  capabilities: Capability[];
}) {
  const labelFor = (key: string) =>
    capabilities.find((c) => c.key === key)?.label ?? key;
  const unitFor = (key: string) =>
    capabilities.find((c) => c.key === key)?.quota_unit ?? "";
  const periodFor = (key: string) =>
    capabilities.find((c) => c.key === key)?.quota_period ?? "lifetime";

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {resolutions.map((r) => {
        const usage = r.usage;
        if (!usage) return null;

        const unlimited = usage.unlimited;
        const overLimit = usage.over_limit;
        const atLimit = usage.at_limit;
        const pct = unlimited
          ? 0
          : usage.limit > 0
            ? Math.min(100, Math.round((usage.used / usage.limit) * 100))
            : 0;

        const tone = overLimit
          ? "border-destructive/40 bg-danger-subtle"
          : atLimit
            ? "border-warning/40 bg-warning-subtle"
            : "border-border";
        const barColor = overLimit
          ? "bg-destructive"
          : atLimit
            ? "bg-warning"
            : "bg-primary";

        return (
          <div
            key={r.capability_key}
            className={`rounded-lg border p-3 ${tone}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-medium">
                  {labelFor(r.capability_key)}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                  {periodFor(r.capability_key) === "monthly"
                    ? "rolling monthly"
                    : "lifetime"}
                </div>
              </div>
              {(overLimit || atLimit) && (
                <AlertTriangle
                  className={`h-4 w-4 ${overLimit ? "text-destructive" : "text-warning"}`}
                />
              )}
            </div>
            <div className="mt-3 flex items-baseline gap-1">
              <span className="text-2xl font-semibold tabular-nums">
                {usage.used.toLocaleString()}
              </span>
              <span className="text-sm text-muted-foreground">
                / {unlimited ? <InfinityCell /> : usage.limit.toLocaleString()}{" "}
                {unitFor(r.capability_key)}
              </span>
            </div>
            {!unlimited && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-sm bg-muted">
                <div
                  className={`h-full transition-all ${barColor}`}
                  style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
                />
              </div>
            )}
            {overLimit && (
              <p className="mt-2 text-[11px] text-destructive">
                Over plan limit. Existing data is safe, but new entries are
                blocked until usage drops or you upgrade.
              </p>
            )}
            {!overLimit && atLimit && (
              <p className="mt-2 text-[11px] text-warning">
                You&apos;ve reached your limit. New entries blocked until you
                upgrade or remove existing items.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function InfinityCell() {
  return (
    <span className="inline-flex items-center align-baseline">
      <InfinityIcon className="h-3.5 w-3.5" />
    </span>
  );
}
