import type { Metadata } from "next";
import { AuditLogClient } from "@/components/settings/audit-log-client";

export const metadata: Metadata = { title: "Audit Log · Settings" };

export default function AuditLogSettingsPage() {
  return <AuditLogClient />;
}
