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

const industries = [
  {
    icon: ShoppingBag,
    name: "Retail",
    blurb: "Variants, sizes, pack sizes, fast checkout, returns and exchanges.",
    tags: ["Variants", "Pack sizes", "Returns"],
    href: "/industries/retail",
  },
  {
    icon: Pill,
    name: "Pharmacy",
    blurb: "Batches, expiry tracking, controlled substances, NHIS-friendly.",
    tags: ["Batches", "Expiry", "Compliance"],
    href: "/industries/pharmacy",
  },
  {
    icon: UtensilsCrossed,
    name: "Restaurant & Café",
    blurb: "Tables, modifiers, KOTs, split bills, tabs and tipping.",
    tags: ["KOT", "Tables", "Modifiers"],
    href: "/industries/restaurant",
  },
  {
    icon: ShoppingCart,
    name: "Supermarket",
    blurb: "Weighed items, loyalty, supplier purchase orders, GRNs.",
    tags: ["Scales", "Loyalty", "GRN"],
    href: "/industries/supermarket",
  },
  {
    icon: Scissors,
    name: "Salon & Spa",
    blurb: "Appointments, staff commission, packages, retail upsell.",
    tags: ["Bookings", "Commission", "Packages"],
    href: "/industries/salon",
  },
  {
    icon: Wrench,
    name: "Services & Workshops",
    blurb: "Quotes, deposits, work orders, parts + labour billing.",
    tags: ["Work orders", "Deposits", "Quotes"],
    href: "/industries/services",
  },
];

export function Industries() {
  return (
    <Section id="industries">
      <Container size="wide">
        <SectionHeading
          eyebrow="Industries"
          title="Tuned to how your industry actually operates."
          description="StorePilot ships with sensible defaults (workflows, fields and reports) for the businesses we know best."
        />
        <div className="mt-14 grid gap-px overflow-hidden rounded-md border border-border bg-border md:grid-cols-2 lg:grid-cols-3">
          {industries.map((i) => (
            <Link
              key={i.name}
              href={i.href}
              className="group flex flex-col gap-4 bg-background p-7 transition-colors hover:bg-muted/30"
            >
              <div className="flex items-start justify-between">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-sm bg-primary/10 text-primary">
                  <i.icon className="h-6 w-6" />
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
              <ul className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                {i.tags.map((t, idx) => (
                  <li key={t} className="inline-flex items-center gap-1.5">
                    {idx > 0 ? <span aria-hidden className="text-border">·</span> : null}
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </Link>
          ))}
        </div>
      </Container>
    </Section>
  );
}
