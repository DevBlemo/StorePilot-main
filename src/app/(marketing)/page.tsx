import type { Metadata } from "next";

import { Hero } from "@/components/marketing/home/hero";
import { TrustStrip } from "@/components/marketing/home/trust-strip";
import { ScrollRevealStatement } from "@/components/marketing/scroll-reveal-statement";
import { HowItWorks } from "@/components/marketing/home/how-it-works";
import { Problem } from "@/components/marketing/home/problem";
import { BrandInterlude } from "@/components/marketing/home/brand-interlude";
// import { ProductOverview } from "@/components/marketing/home/product-overview";
// import { ModulesGrid } from "@/components/marketing/home/modules-grid";
import { OfflineDeepDive } from "@/components/marketing/home/offline-deep-dive";
import { AnalyticsShowcase } from "@/components/marketing/home/analytics-showcase";
import { MultiBranch } from "@/components/marketing/home/multi-branch";
import { PaymentsAfrica } from "@/components/marketing/home/payments-africa";
import { Automation } from "@/components/marketing/home/automation";
import { Security } from "@/components/marketing/home/security";
import { Industries } from "@/components/marketing/home/industries";
import { CustomerStories } from "@/components/marketing/home/customer-stories";
// import { PricingTeaser } from "@/components/marketing/home/pricing-teaser";
import { EasyStart } from "@/components/marketing/home/easy-start";
import { TestimonialsShowcase } from "@/components/marketing/home/testimonials-showcase";
import { FaqTeaser } from "@/components/marketing/home/faq";
import { ExploreCta } from "@/components/marketing/home/explore-cta";
import { FinalCta } from "@/components/marketing/home/final-cta";

export const metadata: Metadata = {
  title: "StorePilot: The point of sale built for African storefronts",
  description:
    "Modern, offline-first POS and operations platform for Ghana and West Africa. Checkout, inventory, multi-branch, payments and real-time reporting in one place.",
  openGraph: {
    title: "StorePilot: The point of sale built for African storefronts",
    description:
      "Modern, offline-first POS and operations platform for Ghana and West Africa.",
    type: "website",
    locale: "en_GH",
  },
};

export default function HomePage() {
  return (
    <>
      <Hero />
      <TrustStrip />
      <ScrollRevealStatement text="Reconciling a day of sales takes hours. Closing a shift in StorePilot takes seconds. Every branch, every payment method, one ledger. No guesswork." />
      <HowItWorks />
      <BrandInterlude />
      {/* <Problem /> */}
      {/* <ProductOverview /> */}
      {/* <ModulesGrid /> */}
      {/* <OfflineDeepDive /> */}
      <AnalyticsShowcase />
      {/* <MultiBranch /> */}
      {/* <PaymentsAfrica /> */}
      {/* <Automation /> */}
      {/* <Security /> */}
      <Industries />
      <CustomerStories />
      {/* <PricingTeaser /> */}
      <EasyStart />
      <TestimonialsShowcase />
      <FaqTeaser />
      <ExploreCta />
      <FinalCta />
    </>
  );
}
