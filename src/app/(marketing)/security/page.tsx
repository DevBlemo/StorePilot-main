import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Security | StorePilot",
  description:
    "How StorePilot protects your data: encryption, row-level isolation, audit logging, MFA, and the compliance program.",
};

export default function SecurityPage() {
  return (
    <ComingSoon
      eyebrow="Security & reliability"
      title="The full security posture, in one document."
      description="Encryption, row-level isolation, MFA, audit trails, backup & restore, and our compliance roadmap (GDPR, Ghana DPA, PCI-DSS, SOC 2). The detailed whitepaper is on the way."
      emailTopic="security"
    />
  );
}
