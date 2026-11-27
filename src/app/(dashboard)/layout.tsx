import { requireBackOffice } from "@/lib/auth/guard";
import { getSubscriptionAccess } from "@/lib/billing/access";
import { AuthProvider } from "@/components/providers/auth-provider";
import { SessionBootstrap } from "@/components/providers/session-bootstrap";
import { SubscriptionProvider } from "@/components/providers/subscription-provider";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { ServerPermissionsProvider } from "@/components/providers/server-permissions";

/**
 * Dashboard layout — server component.
 * `requireBackOffice()` handles the four gates in order:
 *   1. Authenticated → /login otherwise.
 *   2. Onboarded → /set-password otherwise.
 *   3. Has a profile + organisation → sign out and /login otherwise.
 *   4. Role has back_office_enabled → /terminal otherwise.
 *
 * On top of that we load the subscription access state and thread it to the
 * client via SubscriptionProvider so the sidebar hides business modules when
 * the org is locked and the shell can surface grace-period warnings. The hard
 * URL block lives in middleware; this drives the UI.
 *
 * Individual pages within this layout layer on `requirePermission(...)` for
 * fine-grained perms (e.g. /employees → manage_employees).
 */
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireBackOffice();
  const access = await getSubscriptionAccess();

  return (
    <AuthProvider
      initialUser={session.user!}
      initialOrganisation={session.organisation!}
      initialBranch={session.branch}
    >
      <SessionBootstrap />
      <SubscriptionProvider
        value={{
          state: access.state,
          locked: access.locked,
          status: access.status,
          planCode: access.planCode,
          planLabel: access.planLabel,
          graceUntil: access.graceUntil,
          graceDaysLeft: access.graceDaysLeft,
          currentPeriodEnd: access.currentPeriodEnd,
        }}
      >
        <ServerPermissionsProvider value={session.permissions}>
          <DashboardShell>{children}</DashboardShell>
        </ServerPermissionsProvider>
      </SubscriptionProvider>
    </AuthProvider>
  );
}
