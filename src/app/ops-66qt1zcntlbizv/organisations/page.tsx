import Link from "next/link";
import { Building2 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { getOwnerContacts } from "@/lib/admin/owner-emails";
import { adminPath } from "@/lib/admin/paths";

interface OrgRow {
  id: string;
  name: string;
  slug: string;
  plan: string;
  industry: string;
  is_active: boolean;
  deleted_at: string | null;
  created_at: string;
  subscriptions: { id: string; status: string; plans: { code: string; label: string } | null } | null;
}

const INDUSTRIES = [
  "all",
  "retail",
  "supermarket",
  "pharmacy",
  "restaurant",
  "wholesale",
  "custom",
] as const;

/**
 * Top-level organisations browser.
 *
 * Org-centric counterpart to /admin/subscriptions. Same dataset (every
 * row in `organisations` joined to its subscription) but the
 * spreadsheet is organised around the org's identity — name, slug,
 * industry — rather than billing state.
 *
 * Soft-deleted orgs surface here too, so admins can find them during
 * the 30-day recovery window. (The customer-side RLS still hides
 * them from tenant users; platform admins see them via the additive
 * 00038 policy.)
 */
export default async function AdminOrganisationsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    industry?: string;
    state?: "all" | "live" | "deleted";
  }>;
}) {
  const { supabase } = await requirePlatformAdmin();
  const params = await searchParams;
  const search = params.q?.trim().toLowerCase() ?? "";
  const industryFilter = params.industry?.trim() ?? "all";
  const stateFilter = params.state ?? "live";

  // One query, with the subscription joined for the inline status badge.
  // Branch / staff counts are surfaced via lateral counts to keep the
  // query simple at this volume.
  let query = supabase
    .from("organisations")
    .select(
      `id, name, slug, plan, industry, is_active, deleted_at, created_at,
       subscriptions!subscriptions_org_id_fkey ( id, status, plans ( code, label ) )`
    )
    .order("created_at", { ascending: false });

  if (stateFilter === "live") {
    query = query.is("deleted_at", null);
  } else if (stateFilter === "deleted") {
    query = query.not("deleted_at", "is", null);
  }
  if (industryFilter !== "all" && (INDUSTRIES as readonly string[]).includes(industryFilter)) {
    query = query.eq("industry", industryFilter);
  }

  const { data } = await query;
  const allRows = (data as OrgRow[] | null) ?? [];
  // Owner contact per org (service-role — see getOwnerContacts).
  const owners = await getOwnerContacts(allRows.map((r) => r.id));
  const rows = search
    ? allRows.filter((r) => {
        const ownerEmail = owners.get(r.id)?.email ?? "";
        const hay = `${r.name} ${r.slug} ${ownerEmail}`.toLowerCase();
        return hay.includes(search);
      })
    : allRows;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Organisations</h1>
        <p className="text-sm text-muted-foreground">
          Every tenant on the platform. Click any to drill into its subscription,
          staff, orders, products, and customers.
        </p>
      </div>

      <form className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
        <input
          type="search"
          name="q"
          defaultValue={search}
          placeholder="Search by name or slug…"
          className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/15 sm:w-64"
        />
        <input type="hidden" name="industry" value={industryFilter} />
        <input type="hidden" name="state" value={stateFilter} />

        <div className="flex flex-wrap gap-1">
          {(["live", "all", "deleted"] as const).map((s) => {
            const isOn = stateFilter === s;
            const usp = new URLSearchParams();
            if (search) usp.set("q", search);
            if (industryFilter !== "all") usp.set("industry", industryFilter);
            usp.set("state", s);
            return (
              <Link
                key={s}
                href={adminPath(`/organisations?${usp.toString()}`)}
                className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors sm:py-1 ${
                  isOn
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-accent"
                }`}
              >
                {s === "live" ? "Live" : s === "deleted" ? "Soft-deleted" : "All"}
              </Link>
            );
          })}
        </div>

        <span className="hidden text-xs text-muted-foreground sm:inline sm:mx-2">·</span>

        <div className="flex flex-wrap gap-1">
          {INDUSTRIES.map((i) => {
            const isOn = industryFilter === i;
            const usp = new URLSearchParams();
            if (search) usp.set("q", search);
            if (stateFilter !== "live") usp.set("state", stateFilter);
            if (i !== "all") usp.set("industry", i);
            return (
              <Link
                key={i}
                href={adminPath(`/organisations?${usp.toString()}`)}
                className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors sm:py-1 ${
                  isOn
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-accent"
                }`}
              >
                {i}
              </Link>
            );
          })}
        </div>
      </form>

      {/* Mobile card list — under sm we render each org as a card for
          readability. Above sm we switch to the tabular layout. */}
      <div className="space-y-2 sm:hidden">
        {rows.map((r) => {
          const subStatus = r.subscriptions?.status;
          const planLabel = r.subscriptions?.plans?.label;
          const planCode = r.subscriptions?.plans?.code;
          const body = (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate font-medium">{r.name}</div>
                  <div className="truncate font-mono text-[11px] text-muted-foreground">
                    {r.slug}
                  </div>
                  {owners.get(r.id)?.email ? (
                    <div className="truncate text-[11px] text-muted-foreground">
                      {owners.get(r.id)!.email}
                    </div>
                  ) : null}
                </div>
                {r.deleted_at ? (
                  <Badge variant="destructive">soft-deleted</Badge>
                ) : r.is_active ? (
                  <Badge variant="secondary">live</Badge>
                ) : (
                  <Badge variant="outline">inactive</Badge>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="outline" className="text-[11px]">
                  {r.industry}
                </Badge>
                {planLabel ? (
                  <span className="text-muted-foreground">
                    {planLabel}
                    <span className="ml-1 font-mono text-[10px]">
                      ({planCode})
                    </span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">no plan</span>
                )}
                {subStatus ? (
                  <StatusBadge status={subStatus} />
                ) : (
                  <span className="text-muted-foreground">no subscription</span>
                )}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                Created {new Date(r.created_at).toLocaleDateString()}
              </div>
            </>
          );
          return (
            <Link
              key={r.id}
              href={orgHref(r)}
              className="block rounded-lg border bg-card p-3 active:bg-accent/40"
            >
              {body}
            </Link>
          );
        })}
        {rows.length === 0 && (
          <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
            No organisations match these filters.
          </div>
        )}
      </div>

      {/* Desktop / tablet table view (sm and up) */}
      <Card className="hidden sm:block">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Organisation</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Industry</th>
                  <th className="hidden whitespace-nowrap px-4 py-2 font-medium md:table-cell">Plan</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Sub status</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">State</th>
                  <th className="hidden whitespace-nowrap px-4 py-2 font-medium lg:table-cell">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => {
                  const subStatus = r.subscriptions?.status;
                  const planLabel = r.subscriptions?.plans?.label;
                  const planCode = r.subscriptions?.plans?.code;
                  return (
                    <tr key={r.id} className="hover:bg-accent/30">
                      <td className="px-4 py-2">
                        <Link href={orgHref(r)} className="block">
                          <div className="font-medium">{r.name}</div>
                          <div className="font-mono text-[11px] text-muted-foreground">
                            {r.slug}
                          </div>
                          {owners.get(r.id)?.email ? (
                            <div className="truncate text-[11px] text-muted-foreground">
                              {owners.get(r.id)!.email}
                            </div>
                          ) : null}
                        </Link>
                      </td>
                      <td className="px-4 py-2">
                        <Badge variant="outline" className="text-[11px]">
                          {r.industry}
                        </Badge>
                      </td>
                      <td className="hidden px-4 py-2 md:table-cell">
                        {planLabel ? (
                          <span>
                            {planLabel}
                            <span className="ml-1 font-mono text-[10px] text-muted-foreground">
                              ({planCode})
                            </span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">None</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {subStatus ? (
                          <StatusBadge status={subStatus} />
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            no subscription
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {r.deleted_at ? (
                          <Badge variant="destructive">soft-deleted</Badge>
                        ) : r.is_active ? (
                          <Badge variant="secondary">live</Badge>
                        ) : (
                          <Badge variant="outline">inactive</Badge>
                        )}
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-2 text-muted-foreground lg:table-cell">
                        {new Date(r.created_at).toLocaleDateString()}
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState
                        icon={<Building2 />}
                        title="No organisations found"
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

/**
 * Where a row points.
 *
 * The tenant detail surface is addressed by *subscription* id, so an org
 * with no subscription used to have nowhere to go and was rendered as dead
 * text. Those rows now point at the gateway at /admin/organisations/[id],
 * which offers to assign a plan and then forwards to the same detail page.
 * Every row is clickable either way.
 */
function orgHref(r: OrgRow): string {
  return r.subscriptions?.id
    ? adminPath(`/subscriptions/${r.subscriptions.id}`)
    : adminPath(`/organisations/${r.id}`);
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
  return (
    <Badge variant={tone as "secondary" | "destructive" | "outline"}>
      {label}
    </Badge>
  );
}
