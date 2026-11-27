import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { getOwnerContact } from "@/lib/admin/owner-emails";
import { ChangePlanForm } from "@/components/admin/change-plan-form";
import { TransitionStatusForm } from "@/components/admin/transition-status-form";
import { BranchOverridesEditor } from "@/components/admin/branch-overrides-editor";
import { GrantOverrideForm } from "@/components/admin/grant-override-form";
import { OverridesTable } from "@/components/admin/overrides-table";
import { OrgDeletionControls } from "@/components/admin/org-deletion-controls";
import { OrgDataWipeControls } from "@/components/admin/org-data-wipe-controls";
import { SupportSessionControls } from "@/components/admin/support-session-controls";
import { OrgUsersList } from "@/components/admin/org-users-list";
import { OrgQuickLinks } from "@/components/admin/org-quick-links";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import { loadActiveImpersonations } from "@/lib/admin/impersonation";
import type {
  Subscription,
  Plan,
  Organisation,
  Branch,
  BranchSubscription,
  Capability,
  CapabilityOverride,
} from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

export default async function AdminSubscriptionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ support?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase } = await requirePlatformAdmin();
  const activeSession = await loadActiveSupportSession();
  const activeImpersonations = await loadActiveImpersonations();

  const { data: sub } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!sub) notFound();

  const subscription = sub as Subscription;

  const [
    { data: org },
    { data: plan },
    { data: plans },
    { data: branches },
    { data: branchSubs },
    { data: capabilities },
    { data: overrides },
    { data: events },
  ] = await Promise.all([
    supabase
      .from("organisations")
      .select("*")
      .eq("id", subscription.org_id)
      .maybeSingle(),
    supabase
      .from("plans")
      .select("*")
      .eq("id", subscription.plan_id)
      .maybeSingle(),
    supabase.from("plans").select("*").order("sort_order"),
    supabase
      .from("branches")
      .select("*")
      .eq("org_id", subscription.org_id)
      .order("created_at"),
    supabase
      .from("branch_subscriptions")
      .select("*")
      .eq("org_id", subscription.org_id),
    supabase
      .from("capabilities")
      .select("*")
      .eq("is_active", true)
      .order("sort_order"),
    supabase
      .from("capability_overrides")
      .select("*")
      .eq("org_id", subscription.org_id)
      .order("granted_at", { ascending: false }),
    supabase
      .from("billing_events")
      .select("*")
      .eq("subscription_id", subscription.id)
      .order("occurred_at", { ascending: false })
      .limit(20),
  ]);

  const orgRow = (org as Organisation | null) ?? null;
  const owner = await getOwnerContact(subscription.org_id);
  const planRow = (plan as Plan | null) ?? null;
  const planList = (plans as Plan[] | null) ?? [];
  const branchList = (branches as Branch[] | null) ?? [];
  const branchSubMap = new Map(
    ((branchSubs as BranchSubscription[] | null) ?? []).map((bs) => [bs.branch_id, bs])
  );
  const capList = (capabilities as Capability[] | null) ?? [];
  const overrideList = (overrides as CapabilityOverride[] | null) ?? [];
  // Org-users list is session-gated. Query only when an active support
  // session for THIS org is open — RLS would return zero rows otherwise.
  const sessionMatchesOrg =
    activeSession?.target_org_id === subscription.org_id;
  const usersList: Array<{
    id: string;
    email: string | null;
    first_name: string | null;
    last_name: string | null;
    role: string;
    is_active: boolean;
    branch_id: string | null;
  }> = sessionMatchesOrg
    ? (
        (
          await supabase
            .from("profiles")
            .select(
              "id, email, first_name, last_name, role, is_active, branch_id"
            )
            .eq("org_id", subscription.org_id)
            .eq("is_active", true)
            .order("first_name", { ascending: true })
        ).data ?? []
      )
    : [];

  const eventList =
    (events as Array<{
      id: string;
      event_type: string;
      occurred_at: string;
      payload: Record<string, unknown>;
    }> | null) ?? [];

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={adminPath("/subscriptions")}
          className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
          All subscriptions
        </Link>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">
              {orgRow?.name ?? "(unnamed org)"}
            </h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-mono">{orgRow?.slug}</span> ·{" "}
              <span className="font-mono">{subscription.org_id.slice(0, 8)}…</span>
            </p>
            {owner?.email ? (
              <p className="mt-0.5 truncate text-sm text-muted-foreground">
                {owner.name ? `${owner.name} · ` : ""}
                <a
                  href={`mailto:${owner.email}`}
                  className="hover:text-foreground hover:underline"
                >
                  {owner.email}
                </a>
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {orgRow?.deleted_at && (
              <Badge variant="destructive">soft-deleted</Badge>
            )}
            <Badge variant={subscription.status === "active" ? "secondary" : "outline"}>
              {subscription.status}
            </Badge>
          </div>
        </div>
      </div>

      {/* Subscription summary */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Current plan
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-semibold">{planRow?.label ?? "None"}</div>
            <div className="font-mono text-xs text-muted-foreground">
              {planRow?.code}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Billing cycle
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div>
              Anchor day:{" "}
              <span className="font-medium">{subscription.billing_anchor_day}</span>
            </div>
            <div className="text-muted-foreground">
              {new Date(subscription.current_period_start).toLocaleDateString()}{" "}
              →{" "}
              {new Date(subscription.current_period_end).toLocaleDateString()}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Lifecycle
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs">
            {subscription.grace_until && (
              <div>
                Grace until:{" "}
                <span className="font-mono">
                  {new Date(subscription.grace_until).toLocaleDateString()}
                </span>
              </div>
            )}
            {subscription.cancel_at_period_end && (
              <div className="text-destructive">Cancels at period end</div>
            )}
            {subscription.canceled_at && (
              <div className="text-muted-foreground">
                Canceled:{" "}
                <span className="font-mono">
                  {new Date(subscription.canceled_at).toLocaleDateString()}
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Mutations */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Change plan</CardTitle>
          </CardHeader>
          <CardContent>
            <ChangePlanForm
              orgId={subscription.org_id}
              currentPlanId={subscription.plan_id}
              plans={planList}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Transition status</CardTitle>
          </CardHeader>
          <CardContent>
            <TransitionStatusForm
              subscriptionId={subscription.id}
              currentStatus={subscription.status}
              orgName={orgRow?.name ?? "(unnamed org)"}
            />
          </CardContent>
        </Card>
      </div>

      {/* Branch overrides */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Branch plan overrides</CardTitle>
          <p className="text-xs text-muted-foreground">
            Branches inherit the org plan unless an override is set.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          <BranchOverridesEditor
            orgId={subscription.org_id}
            branches={branchList}
            branchSubs={Array.from(branchSubMap.values())}
            plans={planList}
            orgPlanId={subscription.plan_id}
          />
        </CardContent>
      </Card>

      {/* Capability overrides */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Capability overrides</CardTitle>
          <p className="text-xs text-muted-foreground">
            Per-org or per-branch grants that take precedence over plan
            entitlements. Always require a reason for the audit trail.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <GrantOverrideForm
            orgId={subscription.org_id}
            branches={branchList}
            capabilities={capList}
          />
          <OverridesTable overrides={overrideList} branches={branchList} />
        </CardContent>
      </Card>

      {/* Recent events */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Billing events</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">When</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Event</th>
                  <th className="hidden whitespace-nowrap px-4 py-2 font-medium md:table-cell">
                    Payload
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {eventList.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-4 py-2 text-xs text-muted-foreground">
                      {new Date(e.occurred_at).toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 font-mono text-xs">
                      {e.event_type}
                    </td>
                    <td className="hidden max-w-md truncate px-4 py-2 font-mono text-[11px] text-muted-foreground md:table-cell">
                      {JSON.stringify(e.payload)}
                    </td>
                  </tr>
                ))}
                {eventList.length === 0 && (
                  <tr>
                    <td
                      colSpan={3}
                      className="px-4 py-8 text-center text-muted-foreground"
                    >
                      No events.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Support session — controls reading this org's PII */}
      <SupportSessionControls
        orgId={subscription.org_id}
        orgName={orgRow?.name ?? "(unnamed org)"}
        activeSession={activeSession}
        requiredHint={sp.support === "required"}
      />

      {/* Quick links to tenant-data viewers (orders / products / customers) */}
      <OrgQuickLinks
        subscriptionId={subscription.id}
        sessionActive={sessionMatchesOrg}
      />

      {/* Org staff list + impersonation entry point (session-gated) */}
      <OrgUsersList
        users={usersList}
        sessionActive={sessionMatchesOrg}
        activeImpersonations={activeImpersonations}
      />

      {/* Clear tenant data without removing the tenant. Sits above the
          delete controls: it is the far more common request, and the one an
          operator should reach for before considering deletion. */}
      {sessionMatchesOrg && (
        <OrgDataWipeControls
          orgId={subscription.org_id}
          orgName={orgRow?.name ?? "(unnamed org)"}
        />
      )}

      {/* Soft-delete / restore controls */}
      <OrgDeletionControls
        orgId={subscription.org_id}
        orgName={orgRow?.name ?? "(unnamed org)"}
        deletedAt={orgRow?.deleted_at ?? null}
      />
    </div>
  );
}
