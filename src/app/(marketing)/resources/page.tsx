import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Resources | StorePilot",
  description: "Guides, docs, and customer stories for getting the most out of StorePilot.",
};

export default function ResourcesPage() {
  return (
    <ComingSoon
      eyebrow="Resources"
      title="Guides, docs, and customer stories."
      description="The resource centre is being assembled: onboarding guides, integration recipes, and case studies from operators across Ghana. Subscribe via the contact form to be notified when it goes live."
      emailTopic="resources"
    />
  );
}
