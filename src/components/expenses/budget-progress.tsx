"use client";

import { Badge } from "@/components/ui/badge";
import { formatMoney, BUDGET_PERIOD_LABEL } from "@/lib/expenses/shared";
import { cn } from "@/lib/utils/cn";
import type { BudgetUtilizationRow } from "@/hooks/use-expenses";

export function budgetScopeLabel(b: {
  category_name: string | null;
  branch_name: string | null;
}): string {
  const category = b.category_name ?? "All spending";
  return b.branch_name ? `${category} · ${b.branch_name}` : category;
}

/**
 * One budget's usage for the current period. State is carried by the badge
 * text and the printed numbers, with the bar colour as reinforcement.
 */
export function BudgetProgress({ budget }: { budget: BudgetUtilizationRow }) {
  const pct = budget.pct_used;
  const remaining = budget.amount - budget.spent;
  const over = pct >= 100;
  const warn = pct >= 90;
  const approaching = pct >= 75;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground">
          {budgetScopeLabel(budget)}
          {over ? (
            <Badge variant="destructive">Over budget</Badge>
          ) : warn ? (
            <Badge variant="destructive">{pct.toFixed(0)}% used</Badge>
          ) : approaching ? (
            <Badge variant="warning">{pct.toFixed(0)}% used</Badge>
          ) : null}
        </p>
        <p className="text-xs tabular-nums text-muted-foreground">
          {formatMoney(budget.spent)} of {formatMoney(budget.amount)}{" "}
          {BUDGET_PERIOD_LABEL[budget.period_type]}
        </p>
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuenow={Math.round(Math.min(pct, 100))}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${budgetScopeLabel(budget)} budget usage`}
      >
        <div
          className={cn(
            "h-full rounded-full",
            warn ? "bg-destructive" : approaching ? "bg-warning" : "bg-primary"
          )}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {over
          ? `${formatMoney(Math.abs(remaining))} over the limit`
          : `${formatMoney(remaining)} left this period`}
      </p>
    </div>
  );
}
