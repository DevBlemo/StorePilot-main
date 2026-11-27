import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatCapabilityValue } from "@/lib/billing/public-plans-shared";
import type { PublicPlan } from "@/lib/billing/public-plans-shared";
import type { Capability, PlanCapability } from "@/types/database";

/**
 * Server component — no client interactivity. Renders a category-grouped
 * matrix of every active capability ✕ every public plan. Values come from
 * plan_capabilities; missing rows show as "—" (capability default applies
 * at resolution time, but the comparison view treats absence as "not in
 * this plan" for marketing clarity).
 */
export function PlanComparisonMatrix({
  plans,
  capabilities,
  matrix,
}: {
  plans: PublicPlan[];
  capabilities: Capability[];
  matrix: PlanCapability[];
}) {
  if (plans.length === 0 || capabilities.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Capability matrix coming soon.
      </p>
    );
  }

  const byPlanByKey = new Map<string, Map<string, unknown>>();
  for (const row of matrix) {
    let m = byPlanByKey.get(row.plan_id);
    if (!m) {
      m = new Map();
      byPlanByKey.set(row.plan_id, m);
    }
    m.set(row.capability_key, row.value);
  }

  // Group capabilities by category, preserving the sort order from the DB.
  const groups = new Map<string, Capability[]>();
  for (const cap of capabilities) {
    const cat = cap.category ?? "Other";
    const list = groups.get(cat) ?? [];
    list.push(cap);
    groups.set(cat, list);
  }

  return (
    <div className="overflow-hidden rounded-md border border-border bg-background shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40">
              <th className="sticky left-0 z-10 bg-background bg-linear-to-r from-muted/64 to-muted/64 px-4 py-3 text-left font-semibold text-foreground">
                Feature
              </th>
              {plans.map((p) => (
                <th
                  key={p.id}
                  className="px-4 py-3 text-center font-semibold text-foreground"
                >
                  {p.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from(groups.entries()).map(([category, caps]) => (
              <CategoryRows
                key={category}
                category={category}
                caps={caps}
                plans={plans}
                byPlanByKey={byPlanByKey}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CategoryRows({
  category,
  caps,
  plans,
  byPlanByKey,
}: {
  category: string;
  caps: Capability[];
  plans: PublicPlan[];
  byPlanByKey: Map<string, Map<string, unknown>>;
}) {
  return (
    <>
      <tr>
        <th
          colSpan={plans.length + 1}
          className="bg-muted/20 px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {prettifyCategory(category)}
        </th>
      </tr>
      {caps.map((cap) => (
        <tr key={cap.key} className="border-b border-border/60 last:border-b-0">
          <td className="sticky left-0 z-10 bg-background px-4 py-3 align-top">
            <div className="font-medium text-foreground">{cap.label}</div>
            {cap.description ? (
              <div className="mt-0.5 text-xs text-muted-foreground">
                {cap.description}
              </div>
            ) : null}
          </td>
          {plans.map((p) => {
            const value = byPlanByKey.get(p.id)?.get(cap.key);
            return (
              <td key={p.id} className="px-4 py-3 text-center align-top">
                <Cell cap={cap} value={value} />
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

function Cell({ cap, value }: { cap: Capability; value: unknown }) {
  if (value === undefined) {
    return <Minus className="mx-auto h-4 w-4 text-muted-foreground/60" aria-label="Not included" />;
  }
  const display = formatCapabilityValue(cap, value);
  if (display === null) {
    return <Minus className="mx-auto h-4 w-4 text-muted-foreground/60" />;
  }
  if (display === "Yes") {
    return <Check className="mx-auto h-4 w-4 text-primary" />;
  }
  if (display === "No") {
    return <Minus className="mx-auto h-4 w-4 text-muted-foreground/60" />;
  }
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center text-foreground/90",
        display === "Unlimited" && "font-semibold text-primary"
      )}
    >
      {display}
    </span>
  );
}

function prettifyCategory(s: string): string {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
