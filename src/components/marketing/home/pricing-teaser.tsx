import Link from "next/link";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";
import { PlanCards } from "@/components/marketing/pricing/plan-cards";
import { loadPublicPlans } from "@/lib/billing/public-plans";

/**
 * Landing-page pricing teaser. Data flows from the `plans` /
 * `plan_capabilities` tables — see src/lib/billing/public-plans.ts.
 * Platform admins set prices via /admin/plans; this card grid reflects
 * whatever they configured.
 */
export async function PricingTeaser() {
  const { plans } = await loadPublicPlans();

  if (plans.length === 0) {
    return (
      <Section id="pricing">
        <Container size="wide">
          <SectionHeading
            eyebrow="Pricing"
            title="Plans coming soon"
            description="Our pricing is being finalised. Get in touch and we'll match you to the right tier."
          />
          <div className="mt-10 text-center">
            <Link
              href="/contact"
              className="inline-flex items-center gap-2 rounded-sm bg-foreground px-5 py-2.5 text-sm font-semibold text-background hover:bg-foreground/90"
            >
              Talk to sales
            </Link>
          </div>
        </Container>
      </Section>
    );
  }

  return (
    <Section id="pricing">
      <Container size="wide">
        <SectionHeading
          eyebrow="Pricing"
          title="Simple pricing. No per-seat surprises."
          description="Pay per branch, not per cashier. Switch plans whenever. Annual billing saves 20%."
        />

        <PlanCards plans={plans} showFullComparisonLink />
      </Container>
    </Section>
  );
}
