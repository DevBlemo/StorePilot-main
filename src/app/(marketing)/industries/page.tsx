import type { Metadata } from "next";
import Link from "next/link";
import {
  ShoppingBag,
  Pill,
  UtensilsCrossed,
  ShoppingCart,
  Scissors,
  Wrench,
  ArrowUpRight,
} from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";

export const metadata: Metadata = {
  title: "Industries | StorePilot",
  description:
    "How StorePilot is tuned for retail, pharmacy, restaurant, supermarket, salon, and service businesses across West Africa.",
};

const industries = [
  {
    slug: "retail",
    icon: ShoppingBag,
    name: "Retail",
    blurb:
      "Variants, sizes, pack sizes, fast checkout, returns and exchanges.",
  },
  {
    slug: "pharmacy",
    icon: Pill,
    name: "Pharmacy",
    blurb:
      "Batches, expiry tracking, controlled substances, NHIS-friendly invoicing.",
  },
  {
    slug: "restaurant",
    icon: UtensilsCrossed,
    name: "Restaurant & café",
    blurb: "Tables, modifiers, KOTs, split bills, tabs, and tipping.",
  },
  {
    slug: "supermarket",
    icon: ShoppingCart,
    name: "Supermarket",
    blurb: "Weighed items, loyalty, supplier purchase orders, GRNs.",
  },
  {
    slug: "salon",
    icon: Scissors,
    name: "Salon & spa",
    blurb: "Appointments, staff commission, packages, retail upsell.",
  },
  {
    slug: "services",
    icon: Wrench,
    name: "Services & workshops",
    blurb: "Quotes, deposits, work orders, parts + labour billing.",
  },
  {
    slug: "multi-branch",
    icon: ShoppingBag,
    name: "Multi-branch chains",
    blurb:
      "Roll-up reporting, branch P&L, inter-branch transfers, central catalogue.",
  },
];

export default function IndustriesPage() {
  return (
    <Section>
      <Container size="wide">
        <SectionHeading
          eyebrow="Industries"
          title="Tuned to how your industry actually operates."
          description="StorePilot ships with sensible defaults (workflows, fields, and reports) for the businesses we know best. Pick yours below to see how the platform fits your day."
        />

        <div className="mt-14 grid gap-px overflow-hidden rounded-md border border-border bg-border md:grid-cols-2 lg:grid-cols-3">
          {industries.map((i) => {
            const Icon = i.icon;
            return (
              <Link
                key={i.slug}
                href={`/industries/${i.slug}`}
                className="group flex flex-col gap-4 bg-background p-7 transition-colors hover:bg-muted/30"
              >
                <div className="flex items-start justify-between">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-sm bg-primary/10 text-primary">
                    <Icon className="h-6 w-6" />
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-foreground">
                    {i.name}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {i.blurb}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </Container>
    </Section>
  );
}
