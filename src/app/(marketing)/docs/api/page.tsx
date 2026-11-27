import type { Metadata } from "next";
import { ComingSoon } from "@/components/marketing/coming-soon";

export const metadata: Metadata = {
  title: "API reference | StorePilot",
  description:
    "REST and webhook reference for the StorePilot platform: endpoints, schemas, authentication, and idempotency rules.",
};

export default function ApiDocsPage() {
  return (
    <ComingSoon
      eyebrow="API reference"
      title="REST and webhook reference."
      description="Endpoints, schemas, authentication, idempotency, and rate-limit rules. The full reference site is on the way. For now, request the OpenAPI draft directly."
      emailTopic="api-docs"
    />
  );
}
