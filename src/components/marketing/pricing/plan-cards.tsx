"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PricingPlans, fromPublicPlan } from "@/components/billing/pricing-plans";
import type { PublicPlan } from "@/lib/billing/public-plans-shared";

type Props = {
  plans: PublicPlan[];
  featuredCode?: string;
  /** Show the "See full comparison" footer link (only on the teaser). */
  showFullComparisonLink?: boolean;
};

/**
 * Marketing pricing grid. Data comes from the `plans` + `plan_capabilities`
 * tables via loadPublicPlans() — no hardcoded prices, no hardcoded features.
 *
 * Uses the shared <PricingPlans> component so it stays visually identical to
 * the in-app Billing page and the Subscription Required screen. CTAs route
 * through /register?plan=<code>&cycle=<cycle> for visitors; the auth flow
 * forwards them to /checkout once their org is provisioned.
 */
export function PlanCards({ plans, featuredCode, showFullComparisonLink }: Props) {
  // Feature the explicit code, else the second plan (the mid-tier convention),
  // else the only plan.
  const feature =
    featuredCode ?? (plans.length >= 2 ? plans[1]?.code : plans[0]?.code);
  const views = plans.map((p) => fromPublicPlan(p, p.code === feature));

  return (
    <>
      <PricingPlans
        className="mt-10"
        plans={views}
        renderCta={({ plan, cycle }) => {
          const isCustom = plan.monthlyPriceCents == null;
          const isFree = plan.monthlyPriceCents === 0;
          const href = isCustom
            ? `/contact?topic=enterprise&plan=${plan.code}`
            : `/register?plan=${plan.code}&cycle=${cycle}`;
          const label = isCustom
            ? "Talk to sales"
            : isFree
              ? "Start free"
              : "Get started";
          return (
            <Button
              asChild
              className="w-full"
              variant={plan.featured ? "default" : "outline"}
            >
              <Link href={href}>
                {label}
                <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          );
        }}
      />

      {showFullComparisonLink ? (
        <p className="mt-8 text-center text-sm text-muted-foreground">
          Need help choosing?{" "}
          <Link
            href="/pricing"
            className="font-semibold text-foreground underline-offset-4 hover:underline"
          >
            See full pricing &amp; comparison →
          </Link>
        </p>
      ) : null}
    </>
  );
}
