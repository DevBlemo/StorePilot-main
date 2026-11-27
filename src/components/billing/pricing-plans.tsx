"use client";

import { useState } from "react";
import { Check, Star } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatPrice, type PublicPlan } from "@/lib/billing/public-plans-shared";
import type { BillingCycle } from "@/types/database";

/**
 * Shared, presentational pricing grid used by every plan surface — the
 * marketing pricing page, the Subscription Required screen, and the in-app
 * Billing & Plan page — so they all look and behave identically.
 *
 * Each caller normalises its own data into `PricingPlanView[]` and supplies a
 * context-aware call-to-action via `renderCta` (Subscribe / Upgrade / Current
 * plan / Get started …). The Monthly⇄Annual toggle, the annual per-month
 * savings math, the "Most popular" treatment and the responsive layout all
 * live here.
 */
export type PricingPlanView = {
  id: string;
  code: string;
  label: string;
  description?: string | null;
  currency: string;
  /** Price per unit per month, in minor units. null = "contact sales". */
  monthlyPriceCents: number | null;
  /** Total price per unit per year, in minor units. */
  yearlyPriceCents: number | null;
  /** Ready-to-render feature strings (e.g. "Unlimited invoices"). */
  features: string[];
  featured?: boolean;
};

export type PlanCtaContext = {
  plan: PricingPlanView;
  cycle: BillingCycle;
  /** The price the customer would pay this cycle (per unit), minor units. */
  priceCents: number | null;
};

/** Normalise a public plan (marketing / subscription surfaces) into a view. */
export function fromPublicPlan(
  plan: PublicPlan,
  featured = false
): PricingPlanView {
  return {
    id: plan.id,
    code: plan.code,
    label: plan.label,
    description: plan.description,
    currency: plan.currency,
    monthlyPriceCents: plan.monthlyPriceCents,
    yearlyPriceCents: plan.yearlyPriceCents,
    features: plan.highlights.map((h) =>
      h.display === "Yes" ? h.label : `${h.display} ${h.label.toLowerCase()}`
    ),
    featured,
  };
}

export function PricingPlans({
  plans,
  initialCycle = "monthly",
  perUnit = "branch",
  renderCta,
  className,
}: {
  plans: PricingPlanView[];
  initialCycle?: BillingCycle;
  perUnit?: string;
  renderCta: (ctx: PlanCtaContext) => React.ReactNode;
  className?: string;
}) {
  const [cycle, setCycle] = useState<BillingCycle>(initialCycle);

  const anyYearly = plans.some(
    (p) => p.yearlyPriceCents != null && (p.monthlyPriceCents ?? 0) > 0
  );
  const topSaving = maxSavingsPct(plans);

  const gridCols =
    plans.length >= 4
      ? "sm:grid-cols-2 lg:grid-cols-4"
      : plans.length === 3
        ? "sm:grid-cols-2 lg:grid-cols-3"
        : "sm:grid-cols-2";

  return (
    <div className={className}>
      {anyYearly ? (
        <BillingToggle cycle={cycle} onChange={setCycle} savingsPct={topSaving} />
      ) : null}

      <div className={cn("mt-8 grid gap-6", gridCols)}>
        {plans.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            cycle={cycle}
            perUnit={perUnit}
            cta={renderCta}
          />
        ))}
      </div>
    </div>
  );
}

// ─── One plan card ──────────────────────────────────────────────────────────

function PlanCard({
  plan,
  cycle,
  perUnit,
  cta,
}: {
  plan: PricingPlanView;
  cycle: BillingCycle;
  perUnit: string;
  cta: (ctx: PlanCtaContext) => React.ReactNode;
}) {
  const priceCents =
    cycle === "yearly" ? plan.yearlyPriceCents : plan.monthlyPriceCents;
  const price = derivePrice(plan, cycle, perUnit);

  return (
    <div
      className={cn(
        "relative flex flex-col rounded-2xl border bg-card p-6 transition-shadow sm:p-7",
        plan.featured
          ? "border-primary shadow-lg shadow-primary/5 ring-1 ring-primary/30 lg:-translate-y-1"
          : "border-border hover:shadow-md"
      )}
    >
      {plan.featured ? (
        <div className="absolute -top-3.5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground shadow-sm">
          <Star className="h-3 w-3 fill-current" />
          Most popular
        </div>
      ) : null}

      {/* Name + description */}
      <div>
        <h3 className="text-xl font-bold tracking-tight text-foreground">
          {plan.label}
        </h3>
        {plan.description ? (
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {plan.description}
          </p>
        ) : null}
      </div>

      {/* Price */}
      <div className="mt-5">
        <div className="flex items-end gap-2">
          <span className="text-4xl font-bold tracking-tight text-foreground tabular-nums">
            {price.primary}
          </span>
          {price.wasStrike ? (
            <span className="mb-1 text-base font-medium text-muted-foreground line-through tabular-nums">
              {price.wasStrike}
            </span>
          ) : null}
          {price.savingBadge ? (
            <span className="mb-1.5 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              {price.savingBadge}
            </span>
          ) : null}
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">{price.cadence}</p>
      </div>

      {/* CTA — above the feature list, matching the reference layout */}
      <div className="mt-6">{cta({ plan, cycle, priceCents })}</div>

      {/* Features */}
      {plan.features.length > 0 ? (
        <ul className="mt-6 space-y-3 border-t border-border pt-6">
          {plan.features.map((feature, i) => (
            <li key={i} className="flex items-start gap-3 text-sm">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10">
                <Check className="h-3 w-3 text-primary" strokeWidth={3} />
              </span>
              <span className="text-foreground/90">{feature}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ─── Monthly ⇄ Annual toggle (seamless sliding indicator) ────────────────────

function BillingToggle({
  cycle,
  onChange,
  savingsPct,
}: {
  cycle: BillingCycle;
  onChange: (next: BillingCycle) => void;
  savingsPct: number | null;
}) {
  return (
    <div className="flex justify-center">
      <div className="relative inline-grid grid-cols-2 rounded-full border border-border bg-muted/60 p-1 text-sm font-medium">
        {/* Sliding highlight — grid-cols-2 keeps the two segments equal, so a
            50% pill lines up with either half. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-background shadow-sm ring-1 ring-black/5 transition-transform duration-300 ease-out motion-reduce:transition-none dark:ring-white/10"
          style={{
            transform: cycle === "yearly" ? "translateX(100%)" : "translateX(0)",
          }}
        />
        <button
          type="button"
          onClick={() => onChange("monthly")}
          aria-pressed={cycle === "monthly"}
          className={cn(
            "relative z-10 rounded-full px-6 py-2 transition-colors",
            cycle === "monthly"
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          Monthly
        </button>
        <button
          type="button"
          onClick={() => onChange("yearly")}
          aria-pressed={cycle === "yearly"}
          className={cn(
            "relative z-10 flex items-center justify-center gap-1.5 rounded-full px-6 py-2 transition-colors",
            cycle === "yearly"
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          Annual
          {savingsPct ? (
            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
              Save {savingsPct}%
            </span>
          ) : null}
        </button>
      </div>
    </div>
  );
}

// ─── Price + savings helpers ─────────────────────────────────────────────────

type DerivedPrice = {
  primary: string;
  /** Struck-through comparison price (annual view only). */
  wasStrike: string | null;
  savingBadge: string | null;
  cadence: string;
};

function derivePrice(
  plan: PricingPlanView,
  cycle: BillingCycle,
  perUnit: string
): DerivedPrice {
  const { monthlyPriceCents: m, yearlyPriceCents: y, currency } = plan;

  // Contact-sales
  if (m == null) {
    return { primary: "Custom", wasStrike: null, savingBadge: null, cadence: "Tailored to your business" };
  }
  // Free
  if (m === 0) {
    return { primary: "Free", wasStrike: null, savingBadge: null, cadence: `for 1 ${perUnit}` };
  }

  const per = (cents: number) => formatPrice(cents, currency);

  if (cycle === "yearly" && y != null && y > 0) {
    const perMonth = Math.round(y / 12);
    const pct = savingsPct(m, y);
    return {
      primary: per(perMonth),
      wasStrike: pct > 0 ? per(m) : null,
      savingBadge: pct > 0 ? `Save ${pct}%` : null,
      cadence: `per ${perUnit} / month · billed annually`,
    };
  }

  return { primary: per(m), wasStrike: null, savingBadge: null, cadence: `per ${perUnit} / month` };
}

function savingsPct(monthlyCents: number, yearlyTotalCents: number): number {
  if (!monthlyCents || !yearlyTotalCents) return 0;
  const perMonthAnnual = yearlyTotalCents / 12;
  return Math.max(0, Math.round((1 - perMonthAnnual / monthlyCents) * 100));
}

function maxSavingsPct(plans: PricingPlanView[]): number | null {
  let best = 0;
  for (const p of plans) {
    if (p.monthlyPriceCents && p.monthlyPriceCents > 0 && p.yearlyPriceCents) {
      best = Math.max(best, savingsPct(p.monthlyPriceCents, p.yearlyPriceCents));
    }
  }
  return best > 0 ? best : null;
}
