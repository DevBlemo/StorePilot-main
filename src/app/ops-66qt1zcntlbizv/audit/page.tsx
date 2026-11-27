import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { X, Receipt, ScrollText } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { adminPath } from "@/lib/admin/paths";

interface BillingEventRow {
  id: string;
  org_id: string;
  subscription_id: string | null;
  event_type: string;
  occurred_at: string;
  payload: Record<string, unknown>;
  organisations: { name: string; slug: string } | null;
}

interface PlatformAuditRow {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor_id: string | null;
  actor_kind: string;
  actor_role: string | null;
  org_id: string | null;
  branch_id: string | null;
  reason: string | null;
  occurred_at: string;
  organisations: { name: string; slug: string } | null;
}

const PAGE_SIZE = 100;

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ branch?: string; org?: string }>;
}) {
  const { supabase } = await requirePlatformAdmin();
  const { branch: branchFilter, org: orgFilter } = await searchParams;

  // Apply optional filters. branch_id is the more useful pivot for
  // tenant-support work — "what did this store do this week?".
  let auditQuery = supabase
    .from("platform_audit")
    .select(
      "id, entity_type, entity_id, action, actor_id, actor_kind, actor_role, org_id, branch_id, reason, occurred_at, organisations:org_id(name, slug)"
    )
    .order("occurred_at", { ascending: false })
    .limit(PAGE_SIZE);
  if (branchFilter) auditQuery = auditQuery.eq("branch_id", branchFilter);
  if (orgFilter) auditQuery = auditQuery.eq("org_id", orgFilter);

  // If a branch filter is active, look up its name + parent org for the
  // filter chip. Cheap one-row lookup.
  let branchLabel: string | null = null;
  let branchOrgSubscriptionId: string | null = null;
  if (branchFilter) {
    const { data: b } = await supabase
      .from("branches")
      .select("name, org_id, subscriptions:org_id(id)")
      .eq("id", branchFilter)
      .maybeSingle();
    if (b) {
      branchLabel = (b.name as string) ?? null;
      const subs = b.subscriptions as { id: string }[] | { id: string } | null;
      branchOrgSubscriptionId = Array.isArray(subs)
        ? subs[0]?.id ?? null
        : subs?.id ?? null;
    }
  }

  const [{ data: billingEvents }, { data: platformAudit }] = await Promise.all([
    supabase
      .from("billing_events")
      .select(
        "id, org_id, subscription_id, event_type, occurred_at, payload, organisations:org_id(name, slug)"
      )
      .order("occurred_at", { ascending: false })
      .limit(PAGE_SIZE),
    auditQuery,
  ]);

  const events = (billingEvents as BillingEventRow[] | null) ?? [];
  const audit = (platformAudit as PlatformAuditRow[] | null) ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <p className="text-sm text-muted-foreground">
          Append-only history of subscription lifecycle events and capability /
          plan / override changes. Keep this honest. It&apos;s your paper trail
          for compliance and support escalations.
        </p>
      </div>

      {(branchFilter || orgFilter) && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs">
          <span className="text-muted-foreground">Filtering by:</span>
          {branchFilter && (
            <Badge variant="secondary" className="gap-1">
              branch · {branchLabel ?? branchFilter.slice(0, 8) + "…"}
              <Link
                href={
                  branchOrgSubscriptionId
                    ? adminPath(`/subscriptions/${branchOrgSubscriptionId}/branches`)
                    : adminPath("/audit")
                }
                aria-label="Clear branch filter"
              >
                <X className="h-3 w-3" />
              </Link>
            </Badge>
          )}
          {orgFilter && (
            <Badge variant="secondary" className="gap-1">
              org · {orgFilter.slice(0, 8)}…
              <Link href={adminPath("/audit")} aria-label="Clear org filter">
                <X className="h-3 w-3" />
              </Link>
            </Badge>
          )}
        </div>
      )}

      <Tabs defaultValue={branchFilter || orgFilter ? "capability" : "billing"}>
        <TabsList>
          <TabsTrigger value="billing">
            Billing events ({events.length})
          </TabsTrigger>
          <TabsTrigger value="capability">
            Admin actions ({audit.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="billing">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Latest {events.length} billing events
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Subscription state transitions, period renewals, plan changes.
              </p>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto"><table className="w-full min-w-3xl text-sm">
                <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                  <tr>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">When</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Event</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Org</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Subscription</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Payload</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {events.map((e) => (
                    <tr key={e.id} className="hover:bg-accent/20">
                      <td className="px-4 py-2 text-xs text-muted-foreground">
                        {new Date(e.occurred_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-2">
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {e.event_type}
                        </Badge>
                      </td>
                      <td className="px-4 py-2">
                        <div className="text-sm">
                          {e.organisations?.name ?? "(unnamed)"}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {e.organisations?.slug ?? e.org_id.slice(0, 8) + "…"}
                        </div>
                      </td>
                      <td className="px-4 py-2 text-xs">
                        {e.subscription_id ? (
                          <Link
                            href={adminPath(`/subscriptions/${e.subscription_id}`)}
                            className="text-primary underline-offset-2 hover:underline"
                          >
                            {e.subscription_id.slice(0, 8)}…
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">None</span>
                        )}
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] text-muted-foreground">
                        {compactJson(e.payload)}
                      </td>
                    </tr>
                  ))}
                  {events.length === 0 && (
                    <tr>
                      <td colSpan={5}>
                        <EmptyState
                          icon={<Receipt />}
                          title="No billing events yet"
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table></div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="capability">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Latest {audit.length} admin actions
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Every mutation to platform-controlled state: catalog edits,
                plan / capability changes, override grants and revocations,
                platform-admin membership changes, subscription transitions.
              </p>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto"><table className="w-full min-w-3xl text-sm">
                <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                  <tr>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">When</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Actor</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Entity</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Action</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Org</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {audit.map((a) => (
                    <tr key={a.id} className="hover:bg-accent/20">
                      <td className="px-4 py-2 text-xs text-muted-foreground">
                        {new Date(a.occurred_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-2 text-xs">
                        <div className="flex items-center gap-1">
                          <Badge
                            variant={
                              a.actor_kind === "platform_admin"
                                ? "secondary"
                                : "outline"
                            }
                            className="text-[10px]"
                          >
                            {a.actor_kind}
                          </Badge>
                          {a.actor_role && (
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {a.actor_role}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <div className="font-mono text-xs">{a.entity_type}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {a.entity_id.length > 24
                            ? a.entity_id.slice(0, 8) + "…"
                            : a.entity_id}
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <Badge variant="outline" className="text-[11px]">
                          {a.action}
                        </Badge>
                      </td>
                      <td className="px-4 py-2 text-xs">
                        {a.organisations?.name ?? (
                          <span className="text-muted-foreground">platform</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-xs text-muted-foreground">
                        {a.reason ?? "None"}
                      </td>
                    </tr>
                  ))}
                  {audit.length === 0 && (
                    <tr>
                      <td colSpan={6}>
                        <EmptyState
                          icon={<ScrollText />}
                          title="No admin actions yet"
                          description="Actions taken in this console are recorded here."
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table></div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function compactJson(value: unknown): string {
  if (value === null || value === undefined) return "None";
  const s = JSON.stringify(value);
  return s.length > 80 ? s.slice(0, 80) + "…" : s;
}
