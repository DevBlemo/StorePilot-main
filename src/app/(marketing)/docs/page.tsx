import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Documentation | StorePilot",
  description:
    "Setup guides, integration recipes, and the StorePilot API reference.",
};

export default function DocsPage() {
  return (
    <ComingSoon
      eyebrow="Documentation"
      title="Setup guides and integration recipes."
      description="The public docs site is being assembled. Get in touch if you need a specific guide today (setup, CSV import, payments configuration) and we'll send the current draft."
      emailTopic="docs"
    />
  );
}
