import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Careers | StorePilot",
  description:
    "Help build the operating system for African storefronts. Roles in engineering, design, sales, and customer success.",
};

export default function CareersPage() {
  return (
    <ComingSoon
      eyebrow="Careers"
      title="Help us build it."
      description="We're hiring across engineering, design, sales, and customer success. The full careers page is coming. For now, send your CV and a note about how you'd like to contribute."
      emailTopic="careers"
    />
  );
}
