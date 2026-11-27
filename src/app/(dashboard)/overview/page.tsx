import { requireFullBackOffice } from "@/lib/auth/guard";
import type { Metadata } from "next";
import { getSessionContext } from "@/lib/auth/session";
import { getSubscriptionAccess } from "@/lib/billing/access";
import { loadPublicPlans } from "@/lib/billing/public-plans";
import { OverviewDashboard } from "@/components/overview/overview-dashboard";
import { SubscriptionRequired } from "@/components/billing/subscription-required";

export const metadata: Metadata = {
  title: "Home",
};

export default async function OverviewPage() {
  // Someone here only for Expenses has no Home page; send them there.
  await requireFullBackOffice();
  const session = await getSessionContext();
  const access = await getSubscriptionAccess();

  // No active subscription → the whole dashboard is the Subscription Required
  // surface. Business modules are already hidden from the sidebar and blocked
  // by middleware; this is where a locked org lands and subscribes.
  if (access.locked) {
    const { plans } = await loadPublicPlans();
    return (
      <SubscriptionRequired
        plans={plans}
        status={access.status}
        businessName={session.organisation?.name}
      />
    );
  }

  const greeting = session.user
    ? `Welcome back, ${session.user.first_name}`
    : "Dashboard overview";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-foreground">{greeting}</h1>
        <p className="text-sm text-muted-foreground">
          {session.organisation?.name ?? "Sales analytics and business insights"}
        </p>
      </div>

      {/* Live figures — the page used to show fixed zeros and placeholders. */}
      <OverviewDashboard />
    </div>
  );
}
