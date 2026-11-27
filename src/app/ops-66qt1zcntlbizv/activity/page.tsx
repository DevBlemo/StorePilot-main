import Link from "next/link";
import { Activity, Database } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { adminPath } from "@/lib/admin/paths";
import { ActivityEventCard } from "@/components/admin/activity-event-card";
import {
  PERIODS,
  clusterEvents,
  isNotInstalled,
  parsePeriod,
  type ActivityBurst,
} from "@/lib/admin/activity";

/**
 * What every organisation has been doing: who did what kind of thing, to
 * how many records, and when. Mass deletions and data wipes are flagged.
 *
 * Metadata only: no product names or values. The exact records and field
 * changes are on each organisation's Activity tab, which needs a support
 * session like every other view of a customer's data.
 */

type Search = {
  period?: string;
  org?: string;
  who?: string;
  risky?: string;
  until?: string;
};

const LIMIT = 300;

export default async function AdminActivityPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const { supabase } = await requirePlatformAdmin();
  const sp = await searchParams;
  const period = parsePeriod(sp.period, "7d");
  const who = sp.who === "staff" || sp.who === "platform_admin" ? sp.who : undefined;
  const risky = sp.risky === "1";
  const orgId = sp.org || undefined;
  const until = sp.until && !Number.isNaN(Date.parse(sp.until)) ? sp.until : undefined;

  const untilDate = until ? new Date(until) : new Date();
  const since = new Date(untilDate.getTime() - PERIODS[period].ms);

  const [feed, orgs] = await Promise.all([
    supabase.rpc("platform_activity_feed", {
      p_since: since.toISOString(),
      p_until: untilDate.toISOString(),
      p_org_id: orgId ?? null,
      p_flagged: risky,
      p_actor: who ?? null,
      p_limit: LIMIT,
    }),
    supabase.from("organisations").select("id, name").order("name"),
  ]);

  const bursts = (feed.data ?? []) as ActivityBurst[];
  const events = clusterEvents(bursts);
  const oldest = bursts.length ? bursts[bursts.length - 1].started_at : null;

  const href = (patch: Partial<Search>) => {
    const next: Search = { period, org: orgId, who, risky: risky ? "1" : undefined, ...patch };
    const usp = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) usp.set(k, v);
    return adminPath(`/activity?${usp.toString()}`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Activity</h1>
        <p className="text-sm text-muted-foreground">
          What each business did and when, including anything platform admins did to their
          accounts. Open a business to see exactly which records changed.
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap gap-1">
          {(Object.keys(PERIODS) as (keyof typeof PERIODS)[]).map((p) => (
            <Pill key={p} href={href({ period: p, until: undefined })} on={p === period}>
              Last {PERIODS[p].label}
            </Pill>
          ))}
          <span className="mx-1 hidden self-center text-xs text-muted-foreground sm:inline">·</span>
          <Pill href={href({ who: undefined })} on={!who}>Everyone</Pill>
          <Pill href={href({ who: "staff" })} on={who === "staff"}>Their staff</Pill>
          <Pill href={href({ who: "platform_admin" })} on={who === "platform_admin"}>
            Platform admins
          </Pill>
          <span className="mx-1 hidden self-center text-xs text-muted-foreground sm:inline">·</span>
          <Pill href={href({ risky: risky ? undefined : "1" })} on={risky}>
            Needs attention only
          </Pill>
        </div>

        <form className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input type="hidden" name="period" value={period} />
          {who && <input type="hidden" name="who" value={who} />}
          {risky && <input type="hidden" name="risky" value="1" />}
          <select
            name="org"
            defaultValue={orgId ?? ""}
            aria-label="Business"
            className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm sm:h-9 sm:w-72"
          >
            <option value="">All businesses</option>
            {(orgs.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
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
      </div>

      {isNotInstalled(feed.error) ? (
        <EmptyState
          icon={<Database />}
          title="The activity trail needs a one-time database update"
          description="Run migration 00093_activity_trail.sql in the Supabase SQL editor, then reload this page."
        />
      ) : feed.error ? (
        <EmptyState icon={<Activity />} title="Couldn't load activity" description={feed.error.message} />
      ) : events.length === 0 ? (
        <EmptyState
          icon={<Activity />}
          title="Nothing recorded in this period"
          description="Try a longer period, or clear the filters."
        />
      ) : (
        <div className="space-y-3">
          {events.map((e) => (
            <ActivityEventCard key={e.key} event={e} showOrg />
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
