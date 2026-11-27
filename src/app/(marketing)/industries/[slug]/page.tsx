import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ComingSoon } from "@/components/marketing/coming-soon";

const industries: Record<string, { name: string; blurb: string }> = {
  retail: {
    name: "Retail",
    blurb:
      "Variants, sizes, pack sizes, fast checkout, and returns, purpose-built for shops where every second at the till counts.",
  },
  pharmacy: {
    name: "Pharmacy",
    blurb:
      "Batches, expiry tracking, controlled substances, and NHIS-friendly invoicing: the controls a pharmacy actually needs.",
  },
  restaurant: {
    name: "Restaurant & café",
    blurb:
      "Tables, modifiers, KOTs, split bills, tabs, and tipping, with front-of-house and kitchen on the same data.",
  },
  supermarket: {
    name: "Supermarket",
    blurb:
      "Weighed items, loyalty, supplier purchase orders, and GRNs: the operations backbone for high-volume retail.",
  },
  salon: {
    name: "Salon & spa",
    blurb:
      "Appointments, staff commission, packages, and retail upsell, with booking and POS in one system.",
  },
  services: {
    name: "Services & workshops",
    blurb:
      "Quotes, deposits, work orders, and parts-plus-labour billing: service work, properly tracked.",
  },
  "multi-branch": {
    name: "Multi-branch chains",
    blurb:
      "Roll-up reporting, branch P&L, inter-branch transfers, and central catalogue: one console for the whole chain.",
  },
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const ind = industries[slug];
  if (!ind) return { title: "Industry | StorePilot" };
  return {
    title: `${ind.name} | StorePilot`,
    description: ind.blurb,
  };
}

export default async function IndustryDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const ind = industries[slug];
  if (!ind) notFound();

  return (
    <ComingSoon
      eyebrow={ind.name}
      title={`How StorePilot fits ${ind.name.toLowerCase()}.`}
      description={`${ind.blurb} The full ${ind.name.toLowerCase()} deep-dive is being written up. Get in touch to see the configured demo today.`}
      emailTopic={`industry-${slug}`}
    />
  );
}
