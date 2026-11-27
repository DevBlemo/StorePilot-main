import { redirect } from "next/navigation";
import { requireCapability } from "@/lib/capabilities/enforce";
import { LOYALTY_ENABLED } from "@/lib/loyalty/status";
import { LoyaltySettingsClient } from "@/components/settings/loyalty-settings-client";

/**
 * The settings layout already gates this on `manage_features`, so we only
 * need the capability check here. Plans without `loyalty.program` get
 * redirected to /settings/billing with the missing-cap surfaced.
 */
export default async function LoyaltySettingsPage() {
  // Switched off for every business (src/lib/loyalty/status.ts).
  if (!LOYALTY_ENABLED) redirect("/settings");
  await requireCapability("loyalty.program");
  return <LoyaltySettingsClient />;
}
