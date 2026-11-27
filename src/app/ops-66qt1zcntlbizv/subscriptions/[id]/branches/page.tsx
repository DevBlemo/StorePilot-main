import Link from "next/link";
import { notFound } from "next/navigation";
import { Activity, CreditCard, KeyRound } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { BranchRowActions } from "@/components/admin/branch-row-actions";
import { NewBranchButton } from "@/components/admin/new-branch-button";
import { adminPath } from "@/lib/admin/paths";

interface BranchRow {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  is_active: boolean;
  created_at: string;
}

interface BranchSubscriptionRow {
  branch_id: string;
  plans: { name: string } | null;
}

const PAGE_SIZE = 100;

// Per-branch counts come from a single round-trip per table — we use
// (count: 'exact', head: true) for fast SQL counts and aggregate
// client-side into a Map keyed by branch_id.
async function loadBranchStats(
  supabase: Awaited<ReturnType<typeof requirePlatformAdmin>>["supabase"],
  branchIds: string[]
) {
  if (branchIds.length === 0) {
    return {
      productCounts: new Map<string, number>(),
      staffCounts: new Map<string, number>(),
      orderCounts30d: new Map<string, number>(),
    };
  }

  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [productsRes, staffRes, ordersRes] = await Promise.all([
    supabase
      .from("products")
      .select("branch_id")
      .in("branch_id", branchIds)
      .eq("is_active", true),
    supabase
      .from("profiles")
      .select("branch_id")
      .in("branch_id", branchIds)
      .eq("is_active", true),
    supabase
      .from("orders")
      .select("branch_id")
      .in("branch_id", branchIds)
      .gte("created_at", since30d),
  ]);

  const tally = (rows: { branch_id: string | null }[] | null) => {
    const map = new Map<string, number>();
    for (const r of rows ?? []) {
      if (!r.branch_id) continue;
      map.set(r.branch_id, (map.get(r.branch_id) ?? 0) + 1);
    }
    return map;
  };

  return {
    productCounts: tally(productsRes.data as { branch_id: string | null }[] | null),
    staffCounts: tally(staffRes.data as { branch_id: string | null }[] | null),
    orderCounts30d: tally(ordersRes.data as { branch_id: string | null }[] | null),
  };
}

export default async function OrgBranchesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase } = await requirePlatformAdmin();

  const { data: sub } = await supabase
    .from("subscriptions")
    .select("id, org_id, organisations:org_id (name, slug)")
    .eq("id", id)
    .maybeSingle();
  if (!sub) notFound();

  const subscription = sub as unknown as {
    id: string;
    org_id: string;
    organisations: { name: string; slug: string } | null;
  };
  const orgName = subscription.organisations?.name ?? "(unnamed org)";
  const orgSlug = subscription.organisations?.slug ?? "";

  const session = await loadActiveSupportSession();
  const sessionActive = session?.target_org_id === subscription.org_id;

  // Branches are NOT in the session-gated read list (00046) — they're
  // org metadata, not PII. But we still gate WRITES behind a support
  // session via the admin_* RPCs. Reading without a session is fine and
  // keeps the "find an org → look at its branches" flow snappy.
  const branchesRes = await supabase
    .from("branches")
    .select("id, name, address, phone, email, is_active, created_at")
    .eq("org_id", subscription.org_id)
    .order("is_active", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(PAGE_SIZE);

  const branches: BranchRow[] = (branchesRes.data as BranchRow[] | null) ?? [];
  const branchIds = branches.map((b) => b.id);

  const [stats, overridesRes] = await Promise.all([
    loadBranchStats(supabase, branchIds),
    branchIds.length === 0
      ? Promise.resolve({ data: null as BranchSubscriptionRow[] | null })
      : supabase
          .from("branch_subscriptions")
          .select("branch_id, plans:plan_id(name)")
          .in("branch_id", branchIds),
  ]);

  const planOverrides = new Map<string, string>();
  for (const r of (overridesRes.data as BranchSubscriptionRow[] | null) ?? []) {
    planOverrides.set(r.branch_id, r.plans?.name ?? "(custom plan)");
  }

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={subscription.id}
        orgName={orgName}
        orgSlug={orgSlug}
        active="branches"
        sessionActive={sessionActive}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {sessionActive
            ? "Edits and deactivations are recorded in the tenant's audit log."
            : "Open a support session to edit, create, or deactivate branches."}
        </p>
        {sessionActive && (
          <NewBranchButton
            orgId={subscription.org_id}
            orgLabel={orgName}
            subscriptionId={subscription.id}
          />
        )}
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto"><table className="w-full min-w-3xl text-sm">
            <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
              <tr>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Branch</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Contact</th>
                <th className="px-4 py-2 text-right font-medium">Products</th>
                <th className="px-4 py-2 text-right font-medium">Staff</th>
                <th className="px-4 py-2 text-right font-medium">
                  Orders (30d)
                </th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Status</th>
                <th className="w-8 px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {branches.map((b) => {
                const planOverride = planOverrides.get(b.id);
                return (
                  <tr
                    key={b.id}
                    className={`hover:bg-accent/20 ${
                      !b.is_active ? "opacity-50" : ""
                    }`}
                  >
                    <td className="px-4 py-2">
                      <div className="font-medium">{b.name}</div>
                      {b.address && (
                        <div className="text-[11px] text-muted-foreground">
                          {b.address}
                        </div>
                      )}
                      {planOverride && (
                        <Badge variant="outline" className="mt-1 text-[10px]">
                          <CreditCard className="mr-1 h-2.5 w-2.5" />
                          {planOverride}
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      {b.email && <div>{b.email}</div>}
                      {b.phone && (
                        <div className="text-muted-foreground">{b.phone}</div>
                      )}
                      {!b.email && !b.phone && (
                        <span className="text-muted-foreground">None</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {stats.productCounts.get(b.id) ?? 0}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {stats.staffCounts.get(b.id) ?? 0}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      <Link
                        href={adminPath(`/audit?branch=${b.id}`)}
                        className="text-primary underline-offset-2 hover:underline"
                        title="View branch activity"
                      >
                        <span className="inline-flex items-center gap-1">
                          {stats.orderCounts30d.get(b.id) ?? 0}
                          <Activity className="h-3 w-3" />
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-2">
                      {b.is_active ? (
                        <Badge variant="secondary" className="text-[10px]">
                          active
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-[10px] text-muted-foreground"
                        >
                          inactive
                        </Badge>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right">
                      {sessionActive ? (
                        <BranchRowActions
                          branch={{
                            id: b.id,
                            name: b.name,
                            address: b.address,
                            phone: b.phone,
                            email: b.email,
                            is_active: b.is_active,
                          }}
                          orgId={subscription.org_id}
                          orgLabel={orgName}
                          subscriptionId={subscription.id}
                        />
                      ) : (
                        <span className="text-[10px] text-muted-foreground">
                          read-only
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {branches.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center text-muted-foreground"
                  >
                    This organisation has no branches yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table></div>
        </CardContent>
      </Card>

      <Card className="border-dashed">
        <CardContent className="p-4 text-xs text-muted-foreground">
          <div className="font-medium text-foreground">Where things live</div>
          <ul className="mt-2 space-y-1">
            <li className="flex items-center gap-2">
              <CreditCard className="h-3 w-3" />
              <span>
                Branch billing plans (overrides over the org plan) live on the{" "}
                <Link
                  href={adminPath(`/subscriptions/${subscription.id}`)}
                  className="text-primary underline-offset-2 hover:underline"
                >
                  subscription overview
                </Link>
                .
              </span>
            </li>
            <li className="flex items-center gap-2">
              <KeyRound className="h-3 w-3" />
              <span>
                Branch-scoped capability overrides are managed on the{" "}
                <Link
                  href={adminPath("/overrides")}
                  className="text-primary underline-offset-2 hover:underline"
                >
                  Overrides page
                </Link>
                .
              </span>
            </li>
            <li className="flex items-center gap-2">
              <Activity className="h-3 w-3" />
              <span>
                Per-branch admin actions are filterable on the{" "}
                <Link
                  href={adminPath("/audit")}
                  className="text-primary underline-offset-2 hover:underline"
                >
                  Audit log
                </Link>{" "}
                via the <code>?branch=…</code> query parameter.
              </span>
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
