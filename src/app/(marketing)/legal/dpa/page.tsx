import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Data processing agreement | StorePilot",
  description:
    "Our standard data processing agreement (DPA), covering GDPR Article 28 and the Ghana DPA obligations.",
};

export default function DpaPage() {
  return (
    <ComingSoon
      eyebrow="Data processing agreement"
      title="DPA is available on request."
      description="We provide a standard DPA covering GDPR Article 28 and the Ghana Data Protection Act 2012 (Act 843). Request the current version and we'll send it through within one business day."
      emailTopic="dpa"
    />
  );
}
