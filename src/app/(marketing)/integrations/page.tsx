import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Integrations | StorePilot",
  description:
    "Payment gateways, accounting tools, and partner integrations that work with StorePilot out of the box.",
};

export default function IntegrationsPage() {
  return (
    <ComingSoon
      eyebrow="Integrations"
      title="What StorePilot connects to."
      description="MoMo, Paystack, Flutterwave, M-Pesa, and a growing list of accounting and analytics tools. The full directory is being built. For a specific integration question, get in touch."
      emailTopic="integrations"
    />
  );
}
