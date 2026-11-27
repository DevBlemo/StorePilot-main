import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "Book a demo | StorePilot",
  description:
    "See StorePilot on your own data with a guided walkthrough from our team. We'll match the demo to the modules that matter for your business.",
};

export default function DemoPage() {
  return (
    <ComingSoon
      eyebrow="Guided demo"
      title="A 30-minute walkthrough, on your data."
      description="We'll set up a sandbox that mirrors your operation (branches, products, payment methods) and walk you through the modules that fit your business."
      emailTopic="demo"
    />
  );
}
