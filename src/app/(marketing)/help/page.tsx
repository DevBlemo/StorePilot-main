import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Help center | StorePilot",
  description: "Find answers, troubleshoot issues, and get in touch with our support team.",
};

export default function HelpPage() {
  return (
    <ComingSoon
      eyebrow="Help center"
      title="Get answers fast."
      description="The full help centre (searchable articles, troubleshooting guides, and live support) is being built. If you're stuck right now, get in touch and we'll respond directly."
      emailTopic="support"
    />
  );
}
