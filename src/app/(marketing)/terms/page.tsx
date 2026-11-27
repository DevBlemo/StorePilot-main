import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Terms of service | StorePilot",
  description: "The terms that govern your use of StorePilot.",
};

export default function TermsPage() {
  return (
    <ComingSoon
      eyebrow="Terms of service"
      title="Our terms are being finalised."
      description="We'll publish the master agreement shortly. If you need a copy for procurement review now, get in touch and we'll send the current draft."
      emailTopic="terms"
    />
  );
}
