import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Status | StorePilot",
  description: "Real-time status of StorePilot services and recent incidents.",
};

export default function StatusPage() {
  return (
    <ComingSoon
      eyebrow="Status"
      title="System status and incident history."
      description="The public status page is being wired up. For ongoing incidents and operational notes today, contact support and we'll share the current internal status."
      emailTopic="status"
    />
  );
}
