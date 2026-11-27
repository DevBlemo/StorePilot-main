import {
  WifiOff,
  Layers,
  ReceiptText,
  Boxes,
  Building2,
  ShieldAlert,
} from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";

const pains = [
  {
    icon: WifiOff,
    title: "The internet drops mid-sale.",
    body: "Most POS systems freeze when MTN, Vodafone, or fibre flakes out. Your queue grows, customers leave, and shift reports never reconcile.",
  },
  {
    icon: Layers,
    title: "Five tools for one storefront.",
    body: "Spreadsheets for stock, WhatsApp for orders, a separate app for MoMo, another for invoices. Nothing reconciles, nothing reports.",
  },
  {
    icon: Boxes,
    title: "Stock is a guessing game.",
    body: "Low-stock alerts arrive after you've already run out. Expiries get missed. Variants like sizes, batches and units never quite match what's on the shelf.",
  },
  {
    icon: Building2,
    title: "Branches operate in the dark.",
    body: "Each location runs its own version of truth. Head office can't see today's numbers until tomorrow morning, if at all.",
  },
  {
    icon: ReceiptText,
    title: "Receipts and tax are an afterthought.",
    body: "Manual VAT, GRA-ready invoices that aren't, and payment slips you can't match back to the order without a calculator.",
  },
  {
    icon: ShieldAlert,
    title: "Staff and permissions are loose.",
    body: "Discounts get given out, voids happen, cash drawers don't balance, and nobody can tell who did what, when.",
  },
];

export function Problem() {
  return (
    <Section id="problem" tone="muted">
      <Container size="wide">
        <SectionHeading
          eyebrow="The problem"
          title="Running a storefront in 2026 shouldn't feel like 2006."
          description="The tools most businesses cobble together weren't built for African retail, and they certainly weren't built to work when the network doesn't."
        />

        <div className="mt-14 grid gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {pains.map((p) => (
            <div
              key={p.title}
              className="group bg-background p-7 transition-colors hover:bg-muted/40"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-sm bg-destructive/10 text-destructive">
                <p.icon className="h-5 w-5" />
              </span>
              <h3 className="mt-5 text-lg font-semibold text-foreground">
                {p.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {p.body}
              </p>
            </div>
          ))}
        </div>
      </Container>
    </Section>
  );
}
