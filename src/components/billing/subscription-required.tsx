"use client";

import Link from "next/link";
import { Lock, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PricingPlans, fromPublicPlan } from "@/components/billing/pricing-plans";
import type { PublicPlan } from "@/lib/billing/public-plans-shared";

/**
 * Full-screen "Subscription Required" surface. Rendered on Overview (and the
 * billing page) when the org has no active subscription, and reached by the
 * URL gate for any business route. Premium, plan-forward, and it drives
 * straight into the HarpoonSMS checkout.
 */
export function SubscriptionRequired({
  plans,
  status,
  businessName,
}: {
  plans: PublicPlan[];
  /** Effective status: "none" (never subscribed) vs "expired"/"paused". */
  status: string;
  businessName?: string | null;
}) {
  const returning = status !== "none";
  const heading = returning
    ? "Your subscription has ended"
    : "Activate your subscription";
  const subheading = returning
    ? "Renew a plan to unlock your POS, inventory, sales and the rest of your workspace. Your data is safe and waiting."
    : `Choose a plan to unlock StorePilot for ${businessName || "your business"}. You'll get the POS terminal, inventory, sales, customers and everything else the moment payment is confirmed.`;

  // Feature the second plan by default (the mid-tier "most popular" convention).
  const featuredCode =
    plans.find((p) => p.metadata?.featured === true)?.code ?? plans[1]?.code;
  const views = plans.map((p) => fromPublicPlan(p, p.code === featuredCode));

  return (
    <div className="mx-auto max-w-6xl">
      {/* Hero */}
      <div className="rounded-2xl border border-border bg-linear-to-br from-primary/10 via-card to-card p-5 text-center sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-accent px-3 py-1 text-xs font-medium text-brand-text">
          <Lock className="h-3.5 w-3.5" />
          Subscription required
        </div>
        <h1 className="mt-4 text-balance text-2xl font-bold tracking-tight text-foreground sm:text-4xl">
          {heading}
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-pretty text-base text-muted-foreground">
          {subheading}
        </p>
      </div>

      <PricingPlans
        className="mt-8"
        plans={views}
        renderCta={({ plan, cycle }) =>
          plan.monthlyPriceCents == null ? (
            <Button asChild variant="outline" className="w-full">
              <Link href={`/contact?topic=enterprise&plan=${plan.code}`}>
                Talk to sales
              </Link>
            </Button>
          ) : (
            <Button
              asChild
              className="w-full"
              variant={plan.featured ? "default" : "outline"}
            >
              <Link href={`/checkout/${plan.code}?cycle=${cycle}`}>
                Subscribe <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          )
        }
      />

      <p className="mt-8 text-center text-sm text-muted-foreground">
        Payments are collected securely by Mobile Money through HarpoonSMS.
        Questions?{" "}
        <Link href="/contact" className="font-medium text-primary underline-offset-4 hover:underline">
          Talk to our team
        </Link>
        .
      </p>
    </div>
  );
}
