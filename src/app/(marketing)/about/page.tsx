import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "About | StorePilot",
  description:
    "The team and the mission behind StorePilot, building the operating system for African storefronts.",
};

export default function AboutPage() {
  return (
    <ComingSoon
      eyebrow="About"
      title="The team and the mission."
      description="StorePilot is built in Accra, Ghana, by operators and engineers who've worked in retail across West Africa. The full story is on the way. For now, get in touch if you'd like to talk to the team."
      emailTopic="about"
    />
  );
}
