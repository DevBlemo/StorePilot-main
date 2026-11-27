import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Privacy | StorePilot",
  description:
    "How StorePilot collects, uses, and protects your data, and what rights you have over it.",
};

export default function PrivacyPage() {
  return (
    <ComingSoon
      eyebrow="Privacy"
      title="Our privacy policy is being finalised."
      description="We'll publish the full text shortly. For specific questions about how your data is handled, or to make a privacy request, get in touch and we'll respond directly."
      emailTopic="privacy"
    />
  );
}
