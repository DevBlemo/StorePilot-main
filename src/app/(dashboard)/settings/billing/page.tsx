import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireBackOffice } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { loadBillingSnapshot } from "@/lib/billing/queries";
import { getSubscriptionAccess } from "@/lib/billing/access";
import { loadPublicPlans } from "@/lib/billing/public-plans";
import { BillingDashboard } from "@/components/settings/billing-dashboard";
import { SubscriptionRequired } from "@/components/billing/subscription-required";
import { UpgradePromptBanner } from "@/components/settings/upgrade-prompt-banner";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";

export const metadata: Metadata = { title: "Billing · Settings" };

/**
 * Customer-facing billing page.
 *
 * Server component: loads everything the dashboard needs in one pass
 * (subscription + plans + capabilities + branches + resolved entitlements
 * + active overrides). The client tree is stateless from data's
 * perspective — server actions revalidate this route on every change.
 *
 * Permission shape:
 *   - manage_features (gate from settings layout): everyone in the
 *     back-office can SEE the page.
 *   - manage_billing: required to actually mutate. The dashboard
 *     component reads this flag and disables write controls otherwise.
 */
export default async function BillingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ required?: string }>;
}) {
  const session = await requireBackOffice();
  const params = await searchParams;
  const requiredKey = params.required?.trim() || null;

  if (!session.organisation) redirect("/login");

  // Locked (expired / no subscription) → this page becomes the subscribe /
  // renew surface, matching the Overview gate. Switching plans requires a
  // live subscription, so the normal dashboard would only frustrate here.
  const access = await getSubscriptionAccess();
  if (access.locked) {
    const { plans } = await loadPublicPlans();
    return (
      <div className="space-y-4">
        <SettingsPageHeader
          title="Billing & Plan"
          description="Reactivate your subscription to keep using StorePilot."
        />
        <SubscriptionRequired
          plans={plans}
          status={access.status}
          businessName={session.organisation.name}
        />
      </div>
    );
  }

  const snapshot = await loadBillingSnapshot(session.organisation.id);

  // Resolve the redirected-from capability label up front so the banner
  // reads "Stocktakes" rather than the raw key.
  let requiredLabel: string | null = null;
  if (requiredKey) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("capabilities")
      .select("label")
      .eq("key", requiredKey)
      .maybeSingle();
    requiredLabel = (data?.label as string | undefined) ?? requiredKey;
  }

  // manage_billing isn't on the manager role by default — they can view
  // but the action buttons are disabled. This mirrors the assertPermission
  // check on the server-action side so the UI never offers an action that
  // the API will reject.
  const canManage =
    session.permissions.back_office.includes("manage_billing");

  return (
    <div className="space-y-4">
      <SettingsPageHeader
        title="Billing & Plan"
        description="Your current plan, usage, and upgrade options."
      />

      {requiredKey && (
        <UpgradePromptBanner
          capabilityKey={requiredKey}
          capabilityLabel={requiredLabel ?? requiredKey}
        />
      )}

      {snapshot ? (
        <BillingDashboard snapshot={snapshot} canManage={canManage} />
      ) : (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Your organisation doesn&apos;t have a subscription on file yet.
            Reach out to support to get one set up.
          </p>
        </div>
      )}
    </div>
  );
}
