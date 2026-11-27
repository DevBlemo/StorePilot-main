import type { Metadata } from "next";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";
import { PlanCards } from "@/components/marketing/pricing/plan-cards";
import { PlanComparisonMatrix } from "@/components/marketing/pricing/plan-comparison-matrix";
import { loadPublicPlans } from "@/lib/billing/public-plans";

export const metadata: Metadata = {
  title: "Pricing | StorePilot",
  description:
    "Pay per branch, not per cashier. Compare StorePilot plans side-by-side and pick the tier that fits your business.",
};

export default async function PricingPage() {
  const { plans, capabilities, matrix } = await loadPublicPlans();

  return (
    <>
      <Section id="pricing">
        <Container size="wide">
          <SectionHeading
            eyebrow="Pricing"
            title="Pay per branch. Switch plans whenever."
            description="Every plan includes offline POS, payments, and core inventory. Pick the tier that matches the depth of operations you run today, then upgrade as you grow."
          />
          <PlanCards plans={plans} />
        </Container>
      </Section>

      <Section tone="muted">
        <Container size="wide">
          <SectionHeading
            eyebrow="Compare"
            title="What you get on each plan"
            description="Every entitlement is defined in the system: these are the exact limits and features you'll see in the app."
            align="left"
          />
          <div className="mt-10">
            <PlanComparisonMatrix
              plans={plans}
              capabilities={capabilities}
              matrix={matrix}
            />
          </div>
        </Container>
      </Section>
    </>
  );
}
