import { redirect } from "next/navigation";
import Link from "next/link";
import { Lock } from "lucide-react";
import { getSessionContext } from "@/lib/auth/session";
import { getSubscriptionAccess } from "@/lib/billing/access";
import { signOutAction } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";
import { AuthProvider } from "@/components/providers/auth-provider";

export default async function POSLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSessionContext();
  if (!session.user) redirect("/login");
  // Same gate as the dashboard — a freshly-invited cashier who lands on
  // /terminal directly must still set their password first.
  if (session.user.must_change_password) redirect("/set-password");

  // No active subscription → the POS is locked. We render a lock screen
  // rather than redirecting so a punched-in cashier (who can't reach the
  // dashboard) isn't bounced into a loop.
  const access = await getSubscriptionAccess();
  if (access.locked) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background px-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent">
          <Lock className="h-6 w-6 text-brand-text" />
        </div>
        <div className="max-w-md space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Point of sale is locked
          </h1>
          <p className="text-sm text-muted-foreground">
            {session.organisation?.name ?? "This business"} doesn&apos;t have an
            active subscription. An account owner needs to renew before the
            terminal can be used again.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button asChild>
            <Link href="/overview">Manage subscription</Link>
          </Button>
          <form action={signOutAction}>
            <Button type="submit" variant="outline">
              Sign out
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    // The till hydrates the same session store as the back office. It
    // didn't, so a cashier who opened /terminal directly (they have no back
    // office to pass through) had a till with no organisation or user in
    // it: adding a customer failed with "No organisation", payment methods
    // fell back to cash only, receipts lost the business name and header,
    // and checkout could refuse with "Missing user or branch".
    <AuthProvider
      initialUser={session.user}
      initialOrganisation={session.organisation}
      initialBranch={session.branch}
    >
      {/* h-dvh, not h-screen: on phones 100vh includes the area behind the
          browser's address bar, which pushed the bottom Charge bar off screen. */}
      <div className="sp-app flex h-dvh flex-col overflow-hidden bg-background">
        {children}
      </div>
    </AuthProvider>
  );
}
