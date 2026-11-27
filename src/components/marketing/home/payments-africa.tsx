import { CheckBullet, Container, Section, SectionHeading, GradientText } from "@/components/marketing/primitives";

const methods = [
  { name: "MTN MoMo", tag: "Mobile money" },
  { name: "Vodafone Cash", tag: "Mobile money" },
  { name: "AirtelTigo Money", tag: "Mobile money" },
  { name: "M-Pesa", tag: "Mobile money" },
  { name: "Paystack", tag: "Card processor" },
  { name: "Flutterwave", tag: "Card processor" },
  { name: "Visa", tag: "Card scheme" },
  { name: "Mastercard", tag: "Card scheme" },
  { name: "Cash", tag: "In-store" },
  { name: "Store credit", tag: "In-store" },
  { name: "Split tender", tag: "In-store" },
  { name: "Bank transfer", tag: "B2B" },
];

export function PaymentsAfrica() {
  return (
    <Section id="payments" tone="muted">
      <Container size="wide">
        <SectionHeading
          eyebrow="Payments built for Africa"
          title={
            <>
              <GradientText>MoMo, M-Pesa, Paystack</GradientText>, and every other way your customers actually pay.
            </>
          }
          description="Every method, reconciled to the order automatically. No more matching screenshots to receipts at the end of the day."
        />

        <div className="mt-14 grid gap-10 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-7">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {methods.map((m) => (
                <div
                  key={m.name}
                  className="group relative overflow-hidden rounded-sm border border-border bg-background p-4 transition-colors hover:border-primary/50 hover:bg-muted/30"
                >
                  <p className="text-sm font-semibold text-foreground">
                    {m.name}
                  </p>
                  <p className="mt-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                    {m.tag}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5">
            <h3 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Reconciled the moment the customer pays.
            </h3>
            <p className="mt-3 text-muted-foreground">
              StorePilot listens for MoMo and card confirmations and matches
              them to the active order automatically. No more screenshot
              detective work at end of day.
            </p>
            <ul className="mt-6 space-y-3">
              <CheckBullet>
                <span className="font-medium text-foreground">Split tender</span>
                : MoMo + cash + store credit on a single order.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">Auto-reconciliation</span>
                {" "}with Paystack, Flutterwave, MoMo webhooks.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">Refund to source</span>
                : back to the original payment method, not just cash.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">End-of-day blind close</span>
                {" "}with variance reports and float tracking.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">GHS-aware</span>: pricing, taxes (VAT, NHIL, GETFund, COVID), and reporting in cedi out of the box.
              </CheckBullet>
            </ul>
          </div>
        </div>
      </Container>
    </Section>
  );
}
