import Link from "next/link";
import { Plus } from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";

const faqs = [
  {
    q: "Does StorePilot really work without internet?",
    a: "Yes. Every terminal stores products, prices, customers and queued sales in IndexedDB on the device. You can run a full shift offline. The moment connectivity returns, StorePilot reconciles everything automatically, with conflict-free merging across terminals.",
  },
  {
    q: "Which payment methods are supported in Ghana?",
    a: "MTN MoMo, Vodafone Cash, AirtelTigo Money, card payments via Paystack and Flutterwave, Visa and Mastercard schemes, cash, store credit, split tender, and B2B bank transfer. M-Pesa is supported for cross-border operations in East Africa.",
  },
  {
    q: "Can I migrate from my current POS or spreadsheets?",
    a: "Yes. Our CSV importer handles products, variants, customers, suppliers and opening stock. Most single-branch operators migrate in under 2 hours; multi-branch chains usually finish over a weekend with a guided onboarding session.",
  },
  {
    q: "How is pricing structured?",
    a: "Pricing is per branch, not per cashier or terminal. You get unlimited terminals at each branch. Start free on a single branch, upgrade to Growth as you scale, or move to Enterprise when you need SSO, custom integrations, or a dedicated environment.",
  },
  {
    q: "Is my data secure?",
    a: "All data is encrypted in transit (TLS 1.3) and at rest (AES-256). We use row-level security so your data is provably isolated from every other tenant. Daily verified backups, point-in-time recovery, and a tamper-evident audit log are included on every plan.",
  },
  {
    q: "Do you offer training and onboarding support?",
    a: "Every Growth and Enterprise customer gets a guided onboarding. Enterprise includes a named customer success manager, a tailored training plan for your staff, and 24/7 incident support with a hard SLA.",
  },
];

export function FaqTeaser() {
  return (
    <Section id="faq" tone="muted">
      <Container size="narrow">
        <SectionHeading
          eyebrow="FAQ"
          title="Answers to the questions we hear most."
          description="More in the full FAQ, or talk to us directly."
        />

        <div className="mt-12 overflow-hidden rounded-md border border-border bg-background">
          {faqs.map((f, idx) => (
            <details
              key={f.q}
              className={
                "group px-6 py-5 [&_summary::-webkit-details-marker]:hidden" +
                (idx > 0 ? " border-t border-border" : "")
              }
            >
              <summary className="flex cursor-pointer list-none items-start justify-between gap-6 text-left font-semibold text-foreground">
                <span className="text-base sm:text-[1.05rem]">{f.q}</span>
                <span
                  aria-hidden
                  className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-border bg-muted text-muted-foreground transition-all group-open:rotate-45 group-open:border-primary group-open:bg-primary/10 group-open:text-primary"
                >
                  <Plus className="h-4 w-4" />
                </span>
              </summary>
              <p className="mkt-faq-body mt-3 max-w-prose text-sm leading-relaxed text-muted-foreground">
                {f.a}
              </p>
            </details>
          ))}
        </div>

        <p className="mt-8 text-center text-sm text-muted-foreground">
          Still wondering something?{" "}
          <Link href="/faq" className="font-semibold text-foreground underline-offset-4 hover:underline">
            See all FAQs
          </Link>{" "}
          or{" "}
          <Link href="/contact" className="font-semibold text-foreground underline-offset-4 hover:underline">
            talk to a human
          </Link>
          .
        </p>
      </Container>
    </Section>
  );
}
