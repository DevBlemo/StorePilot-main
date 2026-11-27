import Link from "next/link";
import { ArrowRight, PlayCircle } from "lucide-react";
import { Container, Section, GradientText } from "@/components/marketing/primitives";
import { Button } from "@/components/ui/button";

export function FinalCta() {
  return (
    <Section className="overflow-hidden">
      <Container size="wide">
        <div className="relative overflow-hidden rounded-md border border-border bg-card px-6 py-16 sm:px-12 sm:py-20">
          <div
            aria-hidden
            className="absolute inset-0 mkt-dot-grid opacity-30"
            style={{
              maskImage:
                "radial-gradient(ellipse 70% 70% at 50% 50%, #000 30%, transparent 80%)",
              WebkitMaskImage:
                "radial-gradient(ellipse 70% 70% at 50% 50%, #000 30%, transparent 80%)",
            }}
          />

          <div className="relative mx-auto max-w-2xl text-center">
            <h2 className="text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-[2.75rem] lg:leading-[1.1]">
              Ready to give your storefront a{" "}
              <GradientText>serious operating system?</GradientText>
            </h2>
            <p className="mt-4 text-pretty text-base text-muted-foreground sm:text-lg">
              Get started in minutes. Bring your stock list, your team, your
              MoMo number, and run your shift today, with the network or
              without it.
            </p>

            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" className="text-base">
                <Link href="/register">
                  Start free
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="text-base">
                <Link href="/demo">
                  <PlayCircle />
                  Book a guided demo
                </Link>
              </Button>
            </div>

            <p className="mt-4 text-xs text-muted-foreground">
              No setup fees · Pay by Mobile Money · Cancel anytime
            </p>
          </div>
        </div>
      </Container>
    </Section>
  );
}
