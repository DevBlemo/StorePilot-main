import { Quote } from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";

const quotes = [
  {
    body: "When ECG goes off and MTN flakes out, my cashier doesn't even notice. Sales keep going, and by the time I open the dashboard at home, everything's already reconciled.",
    name: "Akosua Mensah",
    role: "Owner, GreenLeaf Grocers",
    location: "Osu, Accra",
    initials: "AM",
  },
  {
    body: "We migrated three branches from a spreadsheet-and-WhatsApp setup in a single weekend. The CSV importer was honestly the make-or-break, and it just worked.",
    name: "Kwame Boateng",
    role: "Operations, Korle Pharma",
    location: "Korle Bu, Accra",
    initials: "KB",
  },
  {
    body: "Head office finally gets real numbers from Kumasi the same day. The branch P&L view is what convinced our accountant.",
    name: "Esi Owusu",
    role: "CFO, Adinkra Mart",
    location: "Adum, Kumasi",
    initials: "EO",
  },
];

export function Testimonials() {
  return (
    <Section id="testimonials" tone="muted">
      <Container size="wide">
        <SectionHeading
          eyebrow="Loved by operators"
          title="Built with and for the businesses we serve."
          description="From single-shop pharmacies to multi-region grocery chains, StorePilot is the system real operators rely on every day."
        />

        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {quotes.map((q) => (
            <figure
              key={q.name}
              className="flex flex-col gap-6 rounded-md border border-border bg-background p-7 transition-colors hover:bg-muted/30"
            >
              <Quote
                aria-hidden
                className="h-7 w-7 text-primary"
                strokeWidth={1.5}
              />
              <blockquote className="text-pretty text-base leading-relaxed text-foreground">
                &ldquo;{q.body}&rdquo;
              </blockquote>
              <figcaption className="mt-auto flex items-center gap-3 border-t border-border pt-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-primary/10 text-sm font-semibold text-primary">
                  {q.initials}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {q.name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {q.role} · {q.location}
                  </p>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <span>★★★★★ 4.9 / 5 on G2</span>
          <span aria-hidden>·</span>
          <span>Capterra · top-rated POS for Africa</span>
          <span aria-hidden>·</span>
          <span>Featured in TechCabal &amp; Disrupt Africa</span>
        </div>
      </Container>
    </Section>
  );
}
