import Link from "next/link";
import { Activity, Database } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { loadTenantViewerContext } from "@/lib/admin/tenant-viewer";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { SessionRequired } from "@/components/admin/session-required";
import { ActivityEventCard } from "@/components/admin/activity-event-card";
import { adminPath } from "@/lib/admin/paths";
import {
  RECORD_TYPES,
  clusterEvents,
  isNotInstalled,
  recordName,
  type ActivityBurst,
} from "@/lib/admin/activity";

/**
 * Everything that happened inside one organisation, newest first: what
 * their staff did and what platform admins did to the account, in one
 * timeline so cause and effect sit next to each other ("support wiped
 * the catalogue, then the owner added a product").
 *
 * Each line opens to the records involved; edits show each changed field
 * before and after. That is customer data, so it needs an open support
 * session (enforced again in org_activity_feed, migration 00093).
 */

const PERIODS = {
  "7d": { label: "7 days", ms: 7 * 86_400_000 },
  "30d": { label: "30 days", ms: 30 * 86_400_000 },
  "90d": { label: "90 days", ms: 90 * 86_400_000 },
  "1y": { label: "year", ms: 365 * 86_400_000 },
} as const;
type Period = keyof typeof PERIODS;

const ACTIONS = { create: "Added", update: "Changed", delete: "Deleted" } as const;

type Search = {
  period?: string;
  action?: string;
  type?: string;
  who?: string;
  q?: string;
  until?: string;
};

const LIMIT = 150;

export default async function OrgActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await loadTenantViewerContext(id);

  const period: Period = sp.period && sp.period in PERIODS ? (sp.period as Period) : "30d";
  const action = sp.action && sp.action in ACTIONS ? sp.action : undefined;
  const type = sp.type && RECORD_TYPES.includes(sp.type) ? sp.type : undefined;
  const who = sp.who || undefined;
  const q = sp.q?.trim() || undefined;
  const until = sp.until && !Number.isNaN(Date.parse(sp.until)) ? sp.until : undefined;

  const untilDate = until ? new Date(until) : new Date();
  const since = new Date(untilDate.getTime() - PERIODS[period].ms);

  const [feed, actors] = ctx.sessionActive
    ? await Promise.all([
        ctx.supabase.rpc("org_activity_feed", {
          p_org_id: ctx.orgId,
          p_since: since.toISOString(),
          p_until: untilDate.toISOString(),
          p_action: action ?? null,
          p_entity_type: type ?? null,
          p_actor_id: who ?? null,
          p_search: q ?? null,
          p_limit: LIMIT,
        }),
        ctx.supabase.rpc("org_activity_actors", { p_org_id: ctx.orgId }),
      ])
    : [null, null];

  const bursts = ((feed?.data ?? []) as ActivityBurst[]).map((b) => ({ ...b, org_id: ctx.orgId }));
  const events = clusterEvents(bursts);
  const oldest = bursts.length ? bursts[bursts.length - 1].started_at : null;
  const people = (actors?.data ?? []) as { actor_id: string; actor_kind: string; actor_name: string }[];

  const base = adminPath(`/subscriptions/${ctx.subscriptionId}/activity`);
  const href = (patch: Partial<Search>) => {
    const next: Search = { period, action, type, who, q, ...patch };
    const usp = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) usp.set(k, v);
    const s = usp.toString();
    return s ? `${base}?${s}` : base;
  };

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={ctx.subscriptionId}
        orgName={ctx.orgName}
        orgSlug={ctx.orgSlug}
        active="activity"
        sessionActive={ctx.sessionActive}
      />

      {!ctx.sessionActive ? (
        <SessionRequired subscriptionId={ctx.subscriptionId} subject="activity logs" />
      ) : (
        <>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1">
              {(Object.keys(PERIODS) as Period[]).map((p) => (
                <Pill key={p} href={href({ period: p, until: undefined })} on={p === period}>
                  Last {PERIODS[p].label}
                </Pill>
              ))}
              <span className="mx-1 hidden self-center text-xs text-muted-foreground sm:inline">·</span>
              <Pill href={href({ action: undefined })} on={!action}>All changes</Pill>
              {(Object.keys(ACTIONS) as (keyof typeof ACTIONS)[]).map((a) => (
                <Pill key={a} href={href({ action: a })} on={action === a}>
                  {ACTIONS[a]}
                </Pill>
              ))}
            </div>

            <form className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_12rem_12rem_auto]">
              <input type="hidden" name="period" value={period} />
              {action && <input type="hidden" name="action" value={action} />}
              <input
                type="search"
                name="q"
                defaultValue={q ?? ""}
                placeholder="Search a product, customer, price, or record ID"
                className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm sm:h-9"
              />
              <select
                name="type"
                defaultValue={type ?? ""}
                aria-label="Record type"
                className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm sm:h-9"
              >
                <option value="">All records</option>
                {RECORD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {capitalise(recordName(t, 2))}
                  </option>
                ))}
              </select>
              <select
                name="who"
                defaultValue={who ?? ""}
                aria-label="Person"
                className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm sm:h-9"
              >
                <option value="">Everyone</option>
                {people.map((p) => (
                  <option key={p.actor_id} value={p.actor_id}>
                    {p.actor_name}
                    {p.actor_kind === "platform_admin" ? " (platform admin)" : ""}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="h-10 rounded-md border border-border bg-card px-4 text-sm font-medium hover:bg-accent sm:h-9"
              >
                Show
              </button>
            </form>
            <p className="text-xs text-muted-foreground">
              Platform admin actions such as data wipes always show, unless you filter by change,
              record type or search.
            </p>
          </div>

          {isNotInstalled(feed?.error ?? null) ? (
            <EmptyState
              icon={<Database />}
              title="The activity trail needs a one-time database update"
              description="Run migration 00093_activity_trail.sql in the Supabase SQL editor, then reload this page."
            />
          ) : feed?.error ? (
            <EmptyState icon={<Activity />} title="Couldn't load activity" description={feed.error.message} />
          ) : events.length === 0 ? (
            <EmptyState
              icon={<Activity />}
              title="Nothing recorded for these filters"
              description="Try a longer period, or clear the filters."
            />
          ) : (
            <div className="space-y-3">
              {events.map((e) => (
                <ActivityEventCard key={e.key} event={e} detailed />
              ))}
              {bursts.length >= LIMIT && oldest && (
                <div className="flex justify-center">
                  <Link
                    href={href({ until: oldest })}
                    className="rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-accent"
                  >
                    Show older
                  </Link>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Pill({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors sm:py-1 ${
        on
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border text-muted-foreground hover:bg-accent"
      }`}
    >
      {children}
    </Link>
  );
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
