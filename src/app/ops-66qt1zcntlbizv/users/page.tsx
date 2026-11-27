import Link from "next/link";
import { Users } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { UserRowActions } from "@/components/admin/user-row-actions";
import { adminPath } from "@/lib/admin/paths";

interface AdminUserRow {
  id: string;
  email: string;
  emailConfirmed: boolean;
  createdAt: string;
  isPlatformAdmin: boolean;
  profile: {
    first_name: string;
    last_name: string;
    role: string;
    is_active: boolean;
    org_id: string;
  } | null;
  org: {
    id: string;
    name: string;
    slug: string;
    deleted_at: string | null;
    /** Subscription id powers the drill-in link — the detail surface
        lives at /admin/subscriptions/[id], not at /admin/organisations/[id]. */
    subscriptionId: string | null;
  } | null;
}

/**
 * User-centric admin browser.
 *
 * Lists every auth.users row, joined to its profile + organisation (if
 * any), with a row-level Delete action that:
 *   * Cascade-nukes the user's tenant if they own one (covers all data +
 *     every staff member in that tenant)
 *   * Just removes the auth row for orphans (signups that never finished)
 *
 * Platform admins are marked and the Delete button is disabled — they're
 * managed via the platform-admin tools, not here.
 */
export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    state?: "all" | "tenant" | "orphan" | "admin";
  }>;
}) {
  await requirePlatformAdmin();
  const params = await searchParams;
  const search = params.q?.trim().toLowerCase() ?? "";
  const stateFilter = params.state ?? "all";

  const admin = createAdminClient();

  // Auth users come from the admin API — the public schema can't see them.
  const { data: authData } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const authUsers = authData?.users ?? [];

  // Profiles + orgs for cross-reference. Admin client bypasses RLS so we
  // get every tenant in one query.
  // Subscription id is pulled through the org so we can deep-link to the
  // detail surface (/admin/subscriptions/[id]) — there is no
  // /admin/organisations/[id] page; that route is just the list.
  const { data: profileRows } = await admin
    .from("profiles")
    .select(
      "id, first_name, last_name, role, is_active, org_id, organisations ( id, name, slug, deleted_at, subscriptions ( id ) )"
    );

  const { data: paRows } = await admin
    .from("platform_admins")
    .select("user_id");

  const profilesById = new Map<string, NonNullable<AdminUserRow["profile"]>>();
  const orgsById = new Map<string, NonNullable<AdminUserRow["org"]>>();
  for (const row of (profileRows ?? []) as Array<Record<string, unknown>>) {
    const id = row.id as string;
    const org = row.organisations as
      | {
          id: string;
          name: string;
          slug: string;
          deleted_at: string | null;
          // Supabase returns the joined `subscriptions` as either a single
          // row (when the FK is UNIQUE) or null. Treat both shapes safely.
          subscriptions: { id: string } | { id: string }[] | null;
        }
      | null;
    profilesById.set(id, {
      first_name: row.first_name as string,
      last_name: row.last_name as string,
      role: row.role as string,
      is_active: row.is_active as boolean,
      org_id: row.org_id as string,
    });
    if (org) {
      const sub = Array.isArray(org.subscriptions)
        ? (org.subscriptions[0] ?? null)
        : org.subscriptions;
      orgsById.set(id, {
        id: org.id,
        name: org.name,
        slug: org.slug,
        deleted_at: org.deleted_at,
        subscriptionId: sub?.id ?? null,
      });
    }
  }
  const platformAdminIds = new Set<string>(
    ((paRows ?? []) as Array<{ user_id: string }>).map((p) => p.user_id)
  );

  const allRows: AdminUserRow[] = authUsers.map((u) => ({
    id: u.id,
    email: u.email ?? "(no email)",
    emailConfirmed: Boolean(u.email_confirmed_at),
    createdAt: u.created_at ?? new Date().toISOString(),
    isPlatformAdmin: platformAdminIds.has(u.id),
    profile: profilesById.get(u.id) ?? null,
    org: orgsById.get(u.id) ?? null,
  }));

  const filteredByState = allRows.filter((r) => {
    if (stateFilter === "all") return true;
    if (stateFilter === "tenant") return r.profile && !r.isPlatformAdmin;
    if (stateFilter === "orphan") return !r.profile && !r.isPlatformAdmin;
    if (stateFilter === "admin") return r.isPlatformAdmin;
    return true;
  });

  const rows = search
    ? filteredByState.filter((r) => {
        const name = r.profile
          ? `${r.profile.first_name} ${r.profile.last_name}`
          : "";
        const orgName = r.org?.name ?? "";
        const hay = `${r.email} ${name} ${orgName}`.toLowerCase();
        return hay.includes(search);
      })
    : filteredByState;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
        <p className="text-sm text-muted-foreground">
          Every auth user on the platform. Delete here cascades through their
          tenant: branches, products, orders, customers, everything they own.
        </p>
      </div>

      <form className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
        <input
          type="search"
          name="q"
          defaultValue={search}
          placeholder="Search by email, name, or organisation…"
          className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/15 sm:w-72"
        />
        <input type="hidden" name="state" value={stateFilter} />

        <div className="flex flex-wrap gap-1">
          {(["all", "tenant", "orphan", "admin"] as const).map((s) => {
            const isOn = stateFilter === s;
            const usp = new URLSearchParams();
            if (search) usp.set("q", search);
            usp.set("state", s);
            const labels: Record<typeof s, string> = {
              all: "All",
              tenant: "Tenant owners",
              orphan: "Orphans",
              admin: "Platform admins",
            };
            return (
              <Link
                key={s}
                href={adminPath(`/users?${usp.toString()}`)}
                className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors sm:py-1 ${
                  isOn
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-accent"
                }`}
              >
                {labels[s]}
              </Link>
            );
          })}
        </div>
      </form>

      {/* Mobile card list — under sm we render each user as a card. */}
      <div className="space-y-2 sm:hidden">
        {rows.map((r) => {
          const displayName = r.profile
            ? `${r.profile.first_name} ${r.profile.last_name}`.trim()
            : null;
          return (
            <div
              key={r.id}
              className="rounded-lg border bg-card p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {displayName || (
                      <span className="italic text-muted-foreground">
                        (no profile)
                      </span>
                    )}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {r.email}
                  </div>
                </div>
                {r.isPlatformAdmin ? (
                  <Badge className="bg-primary/90">platform admin</Badge>
                ) : r.profile ? (
                  <Badge variant="outline" className="text-[11px]">
                    {r.profile.role}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-[11px] text-muted-foreground">
                    orphan
                  </Badge>
                )}
              </div>
              <div className="mt-2 text-xs text-muted-foreground">
                {r.org ? (
                  <>
                    <span className="text-foreground">{r.org.name}</span>
                    <span className="ml-1 font-mono text-[10px]">
                      ({r.org.slug})
                    </span>
                  </>
                ) : r.isPlatformAdmin ? (
                  "(platform)"
                ) : (
                  "(no org)"
                )}
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <div className="text-[11px] text-muted-foreground">
                  {r.emailConfirmed ? "Confirmed" : "Unconfirmed"} · created{" "}
                  {new Date(r.createdAt).toLocaleDateString()}
                </div>
                <UserRowActions
                  userId={r.id}
                  email={r.email}
                  displayName={displayName}
                  orgName={r.org?.name ?? null}
                  isPlatformAdmin={r.isPlatformAdmin}
                  scope={r.profile ? "tenant" : "orphan"}
                />
              </div>
            </div>
          );
        })}
        {rows.length === 0 && (
          <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
            No users match these filters.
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
                <th className="whitespace-nowrap px-4 py-2 font-medium">User</th>
                <th className="hidden whitespace-nowrap px-4 py-2 font-medium md:table-cell">Organisation</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Role</th>
                <th className="hidden whitespace-nowrap px-4 py-2 font-medium lg:table-cell">Confirmed</th>
                <th className="hidden whitespace-nowrap px-4 py-2 font-medium lg:table-cell">Created</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => {
                const displayName = r.profile
                  ? `${r.profile.first_name} ${r.profile.last_name}`.trim()
                  : null;
                const orgState = r.org?.deleted_at ? "(soft-deleted)" : null;
                return (
                  <tr key={r.id} className="hover:bg-accent/30">
                    <td className="px-4 py-2">
                      <div className="font-medium">
                        {displayName || (
                          <span className="text-muted-foreground italic">
                            (no profile)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {r.email}
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground/60">
                        {r.id}
                      </div>
                    </td>
                    <td className="hidden px-4 py-2 md:table-cell">
                      {r.org ? (
                        r.org.subscriptionId ? (
                          <Link
                            href={adminPath(`/subscriptions/${r.org.subscriptionId}`)}
                            className="block hover:underline"
                          >
                            {r.org.name}
                            {orgState && (
                              <span className="ml-1 text-[11px] text-destructive">
                                {orgState}
                              </span>
                            )}
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {r.org.slug}
                            </div>
                          </Link>
                        ) : (
                          <div
                            title="No subscription yet, so drill-in is unavailable. Provision a subscription from the Organisations page."
                            className="cursor-default"
                          >
                            <div className="text-muted-foreground">
                              {r.org.name}
                              {orgState && (
                                <span className="ml-1 text-[11px] text-destructive">
                                  {orgState}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[10px] text-muted-foreground/70">
                              {r.org.slug}
                            </div>
                          </div>
                        )
                      ) : (
                        <span className="text-xs text-muted-foreground italic">
                          {r.isPlatformAdmin ? "(platform)" : "(none)"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      {r.isPlatformAdmin ? (
                        <Badge variant="default" className="bg-primary/90">
                          platform admin
                        </Badge>
                      ) : r.profile ? (
                        <Badge variant="outline" className="text-[11px]">
                          {r.profile.role}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground italic">
                          orphan
                        </span>
                      )}
                    </td>
                    <td className="hidden px-4 py-2 lg:table-cell">
                      {r.emailConfirmed ? (
                        <Badge variant="secondary">yes</Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          pending
                        </Badge>
                      )}
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-2 text-muted-foreground lg:table-cell">
                      {new Date(r.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <UserRowActions
                        userId={r.id}
                        email={r.email}
                        displayName={displayName}
                        orgName={r.org?.name ?? null}
                        isPlatformAdmin={r.isPlatformAdmin}
                        scope={r.profile ? "tenant" : "orphan"}
                      />
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={<Users />}
                      title="No users found"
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
