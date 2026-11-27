import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Changelog | StorePilot",
  description: "What's new in StorePilot: every release, every change.",
};

export default function ChangelogPage() {
  return (
    <ComingSoon
      eyebrow="Changelog"
      title="What's new in StorePilot."
      description="A timeline of every release is on the way. For the highlights of the current cycle, get in touch and we'll send you the latest release notes."
      emailTopic="changelog"
    />
  );
}
