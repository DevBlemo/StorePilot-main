import Link from "next/link";
import { ArrowRight, ShoppingCart, Smartphone, Cloud, Cpu } from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
  GradientText,
  CheckBullet,
} from "@/components/marketing/primitives";
import { Button } from "@/components/ui/button";

export function ProductOverview() {
  return (
    <Section id="product">
      <Container size="wide">
        <SectionHeading
          eyebrow="One platform"
          title={
            <>
              Everything your storefront needs,{" "}
              <GradientText>fused into one system.</GradientText>
            </>
          }
          description="Checkout, inventory, customers, multi-branch, reporting, payments, staff, and admin, designed end-to-end so your data never lives in five disconnected silos."
        />

        <div className="mt-16 grid gap-12 lg:grid-cols-12 lg:items-center">
          {/* Diagram */}
          <div className="relative lg:col-span-7">
            <div className="relative overflow-hidden rounded-md border border-border bg-card p-6 shadow-sm sm:p-10">
              <div
                aria-hidden
                className="absolute inset-0 mkt-dot-grid opacity-50"
                style={{
                  maskImage:
                    "radial-gradient(ellipse 60% 50% at 50% 50%, #000 30%, transparent 80%)",
                  WebkitMaskImage:
                    "radial-gradient(ellipse 60% 50% at 50% 50%, #000 30%, transparent 80%)",
                }}
              />

              <div className="relative mx-auto grid max-w-md grid-cols-3 items-center gap-4 text-center">
                <NodePill icon={Smartphone} label="POS Terminal" />
                <NodePill icon={Cpu} label="StorePilot Core" emphasized />
                <NodePill icon={Cloud} label="Cloud sync" />

                <Connector />
                <div />
                <Connector reverse />

                <NodePill icon={ShoppingCart} label="Mobile checkout" />
                <div className="my-2 hidden text-[10px] uppercase tracking-wider text-muted-foreground sm:block">
                  Real-time
                </div>
                <NodePill icon={Cpu} label="Reporting" />
              </div>

              {/* Bottom ribbon */}
              <div className="relative mt-8 grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
                {[
                  ["Offline", "first"],
                  ["Multi", "branch"],
                  ["Role", "based"],
                  ["Audit", "ready"],
                ].map(([a, b]) => (
                  <div
                    key={a}
                    className="rounded-sm border border-border bg-background px-3 py-2 text-xs font-semibold text-muted-foreground"
                  >
                    {a}-<span className="text-foreground">{b}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Copy */}
          <div className="lg:col-span-5">
            <h3 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              No more glue code. No more spreadsheets.
            </h3>
            <p className="mt-3 text-muted-foreground">
              StorePilot replaces the cobbled-together stack most stores rely
              on with one coherent platform, purpose-built for the realities
              of operating in Ghana and across West Africa.
            </p>
            <ul className="mt-6 space-y-3">
              <CheckBullet>
                <span className="font-medium text-foreground">Single source of truth</span>{" "}
                for products, stock, customers, and sales, across every branch.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">Works without internet</span>{" "}
                from the first tap. When the network returns, every sale syncs cleanly.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">Pay your way</span>:{" "}
                MoMo, M-Pesa, Paystack, card, cash, split payments, and store credit.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">Open APIs</span> and
                a real CSV importer so you can move in from any system in an afternoon.
              </CheckBullet>
            </ul>

            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild>
                <Link href="/features">
                  See every capability <ArrowRight />
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/demo">Book a guided tour</Link>
              </Button>
            </div>
          </div>
        </div>
      </Container>
    </Section>
  );
}

function NodePill({
  icon: Icon,
  label,
  emphasized,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  emphasized?: boolean;
}) {
  return (
    <div
      className={
        "relative mx-auto flex w-full max-w-[140px] flex-col items-center gap-2 rounded-sm border px-3 py-4 " +
        (emphasized
          ? "border-primary bg-primary/10 text-primary"
          : "border-border bg-background text-foreground")
      }
    >
      <Icon className="h-5 w-5" />
      <span className="text-xs font-semibold leading-tight">{label}</span>
    </div>
  );
}

function Connector({ reverse = false }: { reverse?: boolean }) {
  return (
    <div className="flex items-center justify-center" aria-hidden>
      <svg
        viewBox="0 0 80 8"
        className={"h-2 w-full text-primary/60 " + (reverse ? "rotate-180" : "")}
        preserveAspectRatio="none"
      >
        <path
          d="M0 4 L70 4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <path d="M70 1 L78 4 L70 7 Z" fill="currentColor" />
      </svg>
    </div>
  );
}
