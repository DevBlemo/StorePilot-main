import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Case studies | StorePilot",
  description:
    "Real stories from the operators who run on StorePilot every day, from single-shop pharmacies to multi-region grocery chains.",
};

export default function CaseStudiesPage() {
  return (
    <ComingSoon
      eyebrow="Case studies"
      title="The operators who run on StorePilot."
      description="We're putting together case studies from the businesses we serve. If you'd like to be featured, or want to talk to an existing customer in your industry, get in touch."
      emailTopic="case-studies"
    />
  );
}
