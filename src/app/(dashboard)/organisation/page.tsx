import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { SettingsGuard } from "@/components/shared/page-guard";
import { OrganisationPageClient } from "@/components/organisation/organisation-page-client";

export const metadata: Metadata = { title: "Organisation" };

export default async function OrganisationPage() {
  await requirePermission("manage_features");
  return (
    <SettingsGuard>
      <OrganisationPageClient />
    </SettingsGuard>
  );
}
