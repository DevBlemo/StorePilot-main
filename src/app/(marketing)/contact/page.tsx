import type { Metadata } from "next";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";
import { ContactForm } from "@/components/marketing/contact/contact-form";
import { findPublicPlanByCode } from "@/lib/billing/public-plans";

export const metadata: Metadata = {
  title: "Talk to sales | StorePilot",
  description:
    "Tell us about your business and we'll match you to the right StorePilot plan. We typically reply within one business day.",
};

export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string; plan?: string }>;
}) {
  const sp = await searchParams;
  const topic = sp.topic ?? null;
  const plan = sp.plan ? await findPublicPlanByCode(sp.plan) : null;

  const heading =
    topic === "enterprise"
      ? "Build the right enterprise plan together."
      : "Talk to sales.";
  const description = plan
    ? `You're looking at ${plan.label}. Tell us about your operation and we'll get back to you within one business day.`
    : "Tell us a bit about your business and we'll get back to you within one business day.";

  const messageSeed = buildMessageSeed({
    topic,
    planLabel: plan?.label ?? null,
  });

  return (
    <Section id="contact">
      <Container size="narrow">
        <SectionHeading
          eyebrow={topic === "enterprise" ? "Enterprise" : "Contact"}
          title={heading}
          description={description}
        />

        <div className="mx-auto mt-10 max-w-xl">
          <ContactForm
            topic={topic}
            planCode={plan?.code ?? null}
            defaultMessage={messageSeed}
          />

          <p className="mt-6 text-center text-xs text-muted-foreground">
            Prefer email?{" "}
            <a
              href="mailto:sales@storepilot.com"
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              sales@storepilot.com
            </a>
          </p>
        </div>
      </Container>
    </Section>
  );
}

function buildMessageSeed({
  topic,
  planLabel,
}: {
  topic: string | null;
  planLabel: string | null;
}): string {
  if (topic === "enterprise" && planLabel) {
    return `I'm interested in the ${planLabel} plan for my business. `;
  }
  if (planLabel) {
    return `I'd like to learn more about the ${planLabel} plan. `;
  }
  if (topic === "enterprise") {
    return "I'm exploring an enterprise plan for my business. ";
  }
  return "";
}
