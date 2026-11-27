import Link from "next/link";
import { ArrowRight, Mail } from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";
import { Button } from "@/components/ui/button";

/**
 * Generic "this page is on the way" surface for marketing routes that are
 * linked from the header/footer but haven't been built out yet. Keeps the
 * navigation honest — no 404s — and gives visitors a path forward (sales,
 * register, or back to the home page).
 *
 * Use one per route slug; pass a clear, specific title and description that
 * describe what the finished page will cover. Generic copy ("coming soon")
 * burns trust faster than a 404 does.
 */
export function ComingSoon({
  eyebrow,
  title,
  description,
  emailTopic,
}: {
  eyebrow: string;
  title: string;
  description: string;
  /** Forwarded to the contact form as ?topic=... so sales can route the lead. */
  emailTopic?: string;
}) {
  const contactHref = emailTopic
    ? `/contact?topic=${encodeURIComponent(emailTopic)}`
    : "/contact";

  return (
    <Section className="py-24 sm:py-32">
      <Container size="narrow">
        <SectionHeading eyebrow={eyebrow} title={title} description={description} />

        <div className="mx-auto mt-12 max-w-xl rounded-md border border-border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground">
            This page is being built out. In the meantime, our team can answer
            anything you&apos;d hope to find here.
          </p>

          <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild>
              <Link href={contactHref}>
                <Mail />
                Talk to us
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/">
                Back to home
                <ArrowRight />
              </Link>
            </Button>
          </div>
        </div>
      </Container>
    </Section>
  );
}
