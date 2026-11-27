import Link from "next/link";
import { CreditCard } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { getOwnerContacts } from "@/lib/admin/owner-emails";
import { adminPath } from "@/lib/admin/paths";

interface SubscriptionRow {
  id: string;
  org_id: string;
  status: string;
  current_period_end: string;
  created_at: string;
  plans: { code: string; label: string } | null;
  organisations: { name: string; slug: string } | null;
}

export default async function AdminSubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const { supabase } = await requirePlatformAdmin();
  const params = await searchParams;
  const statusFilter = params.status?.trim() || null;
  const search = params.q?.trim() || null;

  let query = supabase
    .from("subscriptions")
    .select(
      "id, org_id, status, current_period_end, created_at, plans(code, label), organisations(name, slug)"
    )
    .order("created_at", { ascending: false });

  if (statusFilter) query = query.eq("status", statusFilter);

  const { data } = await query;
  const allRows = (data as SubscriptionRow[] | null) ?? [];
  // Owner contact per org (service-role — see getOwnerContacts).
  const owners = await getOwnerContacts(allRows.map((r) => r.org_id));
  // Apply search client-side because we need to match on the joined org name.
  const rows = search
    ? allRows.filter((r) => {
        const ownerEmail = owners.get(r.org_id)?.email ?? "";
        const hay = `${r.organisations?.name ?? ""} ${r.organisations?.slug ?? ""} ${r.plans?.label ?? ""} ${ownerEmail}`.toLowerCase();
        return hay.includes(search.toLowerCase());
      })
    : allRows;

  const statuses = [
    "all",
    "active",
    "past_due",
    "paused",
    "canceled",
    "expired",
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Subscriptions</h1>
        <p className="text-sm text-muted-foreground">
          Every org with a subscription. Click an entry to drill into status,
          plan, and per-branch overrides.
        </p>
      </div>

      <form className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
        <input
          type="search"
          name="q"
          defaultValue={search ?? ""}
          placeholder="Search by org name…"
          className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/15 sm:w-64"
        />
        <div className="flex flex-wrap gap-1">
          {statuses.map((s) => {
            const isActive = (statusFilter ?? "all") === s;
            const href =
              s === "all"
                ? adminPath(`/subscriptions${search ? `?q=${encodeURIComponent(search)}` : ""}`)
                : adminPath(`/subscriptions?status=${s}${search ? `&q=${encodeURIComponent(search)}` : ""}`);
            return (
              <Link
                key={s}
                href={href}
                className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors sm:py-1 ${
                  isActive
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-accent"
                }`}
              >
                {s}
              </Link>
            );
          })}
        </div>
      </form>

      {/* Mobile cards */}
      <div className="space-y-2 sm:hidden">
        {rows.map((r) => (
          <Link
            key={r.id}
            href={adminPath(`/subscriptions/${r.id}`)}
            className="block rounded-lg border bg-card p-3 active:bg-accent/40"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate font-medium">
                  {r.organisations?.name ?? "(unnamed)"}
                </div>
                <div className="truncate font-mono text-[11px] text-muted-foreground">
                  {r.organisations?.slug ?? r.org_id.slice(0, 8) + "…"}
                </div>
                {owners.get(r.org_id)?.email ? (
                  <div className="truncate text-[11px] text-muted-foreground">
                    {owners.get(r.org_id)!.email}
                  </div>
                ) : null}
              </div>
              <StatusBadge status={r.status} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="outline">
                {r.plans?.label ?? r.plans?.code ?? "None"}
              </Badge>
              <span className="text-muted-foreground">
                Ends {new Date(r.current_period_end).toLocaleDateString()}
              </span>
            </div>
          </Link>
        ))}
        {rows.length === 0 && (
          <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
            No subscriptions match these filters.
          </div>
        )}
      </div>

      {/* Desktop / tablet table */}
      <Card className="hidden sm:block">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Organisation</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Plan</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Status</th>
                  <th className="hidden whitespace-nowrap px-4 py-2 font-medium md:table-cell">Period ends</th>
                  <th className="hidden whitespace-nowrap px-4 py-2 font-medium lg:table-cell">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="cursor-pointer transition-colors hover:bg-accent/30"
                  >
                    <td className="px-4 py-2">
                      <Link
                        href={adminPath(`/subscriptions/${r.id}`)}
                        className="block"
                      >
                        <div className="font-medium">
                          {r.organisations?.name ?? "(unnamed)"}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {r.organisations?.slug ?? r.org_id.slice(0, 8) + "…"}
                        </div>
                        {owners.get(r.org_id)?.email ? (
                          <div className="truncate text-[11px] text-muted-foreground">
                            {owners.get(r.org_id)!.email}
                          </div>
                        ) : null}
                      </Link>
                    </td>
                    <td className="px-4 py-2">
                      <Link href={adminPath(`/subscriptions/${r.id}`)}>
                        <Badge variant="outline">
                          {r.plans?.label ?? r.plans?.code ?? "None"}
                        </Badge>
                      </Link>
                    </td>
                    <td className="px-4 py-2">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-2 text-muted-foreground md:table-cell">
                      {new Date(r.current_period_end).toLocaleDateString()}
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-2 text-muted-foreground lg:table-cell">
                      {new Date(r.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState
                        icon={<CreditCard />}
                        title="No subscriptions found"
                        description="Try a different search or clear the filters."
                      />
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

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "active" || status === "trialing"
      ? "secondary"
      : status === "past_due" || status === "expired"
        ? "destructive"
        : "outline";
  // Legacy "trialing" orgs have full access — show them as active.
  const label = status === "trialing" ? "active" : status;
  return <Badge variant={tone as "secondary" | "destructive" | "outline"}>{label}</Badge>;
}
