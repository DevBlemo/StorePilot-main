import { notFound, redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getSessionContext } from "@/lib/auth/session";
import { findPublicPlanByCode } from "@/lib/billing/public-plans";
import { formatPrice } from "@/lib/billing/public-plans-shared";
import { CheckoutLauncher } from "@/components/billing/checkout-launcher";
import type { BillingCycle } from "@/types/database";

type Search = { cycle?: string };

export default async function SubscriptionCheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ planCode: string }>;
  searchParams: Promise<Search>;
}) {
  const { planCode } = await params;
  const sp = await searchParams;
  const cycle: BillingCycle = sp.cycle === "yearly" ? "yearly" : "monthly";

  // Auth required — anonymous visitors hit /register?plan=<code>&cycle=<cycle>
  // first; once they're signed in and onboarding has completed they land here.
  const session = await getSessionContext();
  if (!session.user) {
    redirect(
      `/register?plan=${encodeURIComponent(planCode)}&cycle=${encodeURIComponent(cycle)}`
    );
  }

  const plan = await findPublicPlanByCode(planCode);
  if (!plan) notFound();

  const amountCents =
    cycle === "yearly" ? plan.yearlyPriceCents : plan.monthlyPriceCents;

  // Free plan — no gateway involved. Send the user to the in-app billing
  // page where the existing tenant plan change action handles it.
  if (amountCents === 0) {
    redirect(`/settings/billing?plan=${plan.code}`);
  }

  // Contact-sales path — plan has no price configured.
  if (amountCents == null) {
    return (
      <CheckoutShell title={plan.label} description={plan.description}>
        <div className="rounded-xl border border-border bg-muted/30 p-5 text-sm">
          <p className="font-medium text-foreground">
            This plan is priced individually
          </p>
          <p className="mt-1 text-muted-foreground">
            Get in touch with our team to scope your needs and we&apos;ll send
            you a quote.
          </p>
          <Button asChild className="mt-4">
            <a href={`/contact?topic=enterprise&plan=${plan.code}`}>
              Talk to sales <ArrowRight />
            </a>
          </Button>
        </div>
      </CheckoutShell>
    );
  }

  return (
    <CheckoutShell title={plan.label} description={plan.description}>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Order summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-baseline justify-between gap-3 border-b border-border pb-4">
            <div>
              <div className="font-medium text-foreground">{plan.label}</div>
              <div className="text-sm text-muted-foreground">
                Billed {cycle === "yearly" ? "yearly" : "monthly"} · per branch
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-xl font-semibold sm:text-2xl tracking-tight text-foreground">
                {formatPrice(amountCents, plan.currency)}
              </div>
              <div className="text-xs text-muted-foreground">
                / branch / {cycle === "yearly" ? "year" : "month"}
              </div>
            </div>
          </div>

          <CheckoutLauncher
            planCode={plan.code}
            cycle={cycle}
            planLabel={plan.label}
          />

          <p className="text-xs text-muted-foreground">
            Payments are collected by Mobile Money through our secure partner,
            HarpoonSMS. Your plan activates the moment payment is confirmed.
          </p>
        </CardContent>
      </Card>
    </CheckoutShell>
  );
}

function CheckoutShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-muted/30 py-8 sm:py-12">
      <div className="mx-auto max-w-xl space-y-6 px-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Subscribe to {title}
          </h1>
          {description ? (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  );
}
