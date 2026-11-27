import { Container } from "@/components/marketing/primitives";

const logos = [
  "Akwaaba Foods",
  "Korle Pharma",
  "Mensah Retail",
  "GreenLeaf Grocers",
  "Adinkra Mart",
  "Volta Café",
  "Cape Coast Stores",
  "Kumasi Chemists",
];

export function TrustStrip() {
  return (
    <section
      aria-label="Trusted by"
      className="relative mt-10"
    >
      <Container size="wide" className="py-10">
        <p className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Powering storefronts across Ghana &amp; West Africa
        </p>
        <div className="mt-6 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]">
          <div className="mkt-marquee-x flex w-max items-center gap-12 sm:gap-16">
            {[...logos, ...logos].map((name, i) => (
              <span
                key={`${name}-${i}`}
                className="whitespace-nowrap text-base font-semibold tracking-tight text-muted-foreground/80 sm:text-lg"
              >
                {name}
              </span>
            ))}
          </div>
        </div>
      </Container>
    </section>
  );
}
