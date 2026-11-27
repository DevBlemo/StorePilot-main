import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { adminPath } from "@/lib/admin/paths";

/**
 * Platform-admin overview. Renders aggregate stats and the most recent
 * billing events so the developer (me) can scan the state of the
 * platform at a glance before drilling into a specific org.
 *
 * Counts come from cheap COUNT(*) HEAD queries; the events table is
 * append-only so the LIMIT 20 query is also cheap.
 */
export default async function AdminOverviewPage() {
  const { supabase } = await requirePlatformAdmin();

  const [
    { count: orgCount },
    { count: subCount },
    { count: activeSubCount },
    { count: pastDueCount },
    { count: branchOverrideCount },
    { count: capabilityOverrideCount },
    { data: recentEvents },
  ] = await Promise.all([
    supabase.from("organisations").select("id", { count: "exact", head: true }),
    supabase.from("subscriptions").select("id", { count: "exact", head: true }),
    supabase
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("status", "active"),
    supabase
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("status", "past_due"),
    supabase
      .from("branch_subscriptions")
      .select("branch_id", { count: "exact", head: true }),
    supabase
      .from("capability_overrides")
      .select("id", { count: "exact", head: true })
      .is("revoked_at", null),
    supabase
      .from("billing_events")
      .select("id, event_type, occurred_at, org_id, subscription_id, payload")
      .order("occurred_at", { ascending: false })
      .limit(20),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-muted-foreground">
          Platform-wide subscription and capability state.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Organisations" value={orgCount ?? 0} />
        <StatCard label="Subscriptions" value={subCount ?? 0} />
        <StatCard
          label="Active"
          value={activeSubCount ?? 0}
          tone="primary"
        />
        <StatCard
          label="Past due"
          value={pastDueCount ?? 0}
          tone={pastDueCount && pastDueCount > 0 ? "warn" : "default"}
        />
        <StatCard label="Branch overrides" value={branchOverrideCount ?? 0} />
        <StatCard
          label="Active overrides"
          value={capabilityOverrideCount ?? 0}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent billing events</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap px-3 py-2 font-medium sm:px-4">When</th>
                  <th className="whitespace-nowrap px-3 py-2 font-medium sm:px-4">Event</th>
                  <th className="hidden whitespace-nowrap px-3 py-2 font-medium sm:table-cell sm:px-4">
                    Org
                  </th>
                  <th className="whitespace-nowrap px-3 py-2 font-medium sm:px-4">Subscription</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {recentEvents && recentEvents.length > 0 ? (
                  recentEvents.map((e) => (
                    <tr key={e.id} className="hover:bg-accent/30">
                      <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground sm:px-4 sm:text-sm">
                        {new Date(e.occurred_at as string).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs sm:px-4">
                        {e.event_type as string}
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2 font-mono text-xs sm:table-cell sm:px-4">
                        {(e.org_id as string).slice(0, 8)}…
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 sm:px-4">
                        {e.subscription_id ? (
                          <Link
                            className="text-primary underline-offset-2 hover:underline"
                            href={adminPath(`/subscriptions/${e.subscription_id}`)}
                          >
                            {(e.subscription_id as string).slice(0, 8)}…
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">None</span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                      No billing events yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "primary" | "warn";
}) {
  const toneClasses =
    tone === "primary"
      ? "border-primary/40"
      : tone === "warn"
        ? "border-destructive/30 bg-danger-subtle"
        : "";
  return (
    <Card className={toneClasses}>
      <CardContent className="p-4">
        <div className="type-label text-muted-foreground">
          {label}
        </div>
        <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
          {value.toLocaleString()}
        </div>
      </CardContent>
    </Card>
  );
}
