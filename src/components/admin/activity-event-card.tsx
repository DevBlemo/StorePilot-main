import Link from "next/link";
import { ArrowRight, ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { adminPath } from "@/lib/admin/paths";
import {
  ACTOR_LABELS,
  describeBurst,
  fieldName,
  formatValue,
  formatWhen,
  recordName,
  visibleFields,
  wipeGroups,
  type ActivityBurst,
  type ActivityEvent,
  type ActivityItem,
} from "@/lib/admin/activity";

/**
 * One event in the activity trail: who, when, and each kind of change they
 * made. With `detailed`, every line opens to the records involved and, for
 * edits, the fields that changed (org view only — it needs record contents).
 */
export function ActivityEventCard({
  event,
  showOrg = false,
  detailed = false,
}: {
  event: ActivityEvent;
  showOrg?: boolean;
  detailed?: boolean;
}) {
  const orgHref = event.subscription_id
    ? adminPath(`/subscriptions/${event.subscription_id}/activity`)
    : null;

  return (
    <Card className={event.flagged ? "border-destructive/40" : undefined}>
      <div className="space-y-3 p-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{event.actor_name}</span>
              <Badge variant={event.actor_kind === "platform_admin" ? "warning" : "secondary"}>
                {ACTOR_LABELS[event.actor_kind]}
              </Badge>
              {event.flagged && (
                <Badge variant="destructive">
                  <ShieldAlert />
                  Needs attention
                </Badge>
              )}
            </div>
            {event.actor_email && event.actor_email !== event.actor_name && (
              <p className="break-all text-xs text-muted-foreground">{event.actor_email}</p>
            )}
            {showOrg && event.org_name && (
              <p className="text-sm">
                in{" "}
                {orgHref ? (
                  <Link href={orgHref} className="font-medium text-brand-text hover:underline">
                    {event.org_name}
                  </Link>
                ) : (
                  <span className="font-medium">{event.org_name}</span>
                )}
              </p>
            )}
          </div>
          <time
            dateTime={event.ended_at}
            className="shrink-0 text-xs tabular-nums text-muted-foreground"
          >
            {formatWhen(event.ended_at)}
          </time>
        </div>

        <ul className="space-y-2">
          {event.bursts.map((b, i) => (
            <BurstLine key={i} burst={b} detailed={detailed} />
          ))}
        </ul>

        {showOrg && orgHref && (
          <Link
            href={orgHref}
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline"
          >
            See exactly what changed <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    </Card>
  );
}

function BurstLine({ burst: b, detailed }: { burst: ActivityBurst; detailed: boolean }) {
  const items = detailed ? b.items ?? [] : [];
  const headline = (
    <span className={b.flagged ? "font-medium text-destructive" : "font-medium"}>
      {describeBurst(b)}
    </span>
  );

  return (
    <li className="rounded-md bg-secondary/50 px-3 py-2 text-sm">
      {items.length > 0 ? (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
            {headline}
            <span className="shrink-0 text-xs text-muted-foreground group-open:hidden">
              Show {b.row_count > items.length ? `first ${items.length}` : "details"}
            </span>
            <span className="hidden shrink-0 text-xs text-muted-foreground group-open:inline">
              Hide
            </span>
          </summary>
          <ItemList burst={b} items={items} />
        </details>
      ) : (
        headline
      )}

      {b.source === "platform" && b.reason && (
        <p className="mt-1 break-words text-xs text-muted-foreground">
          Reason given: &ldquo;{b.reason}&rdquo;
        </p>
      )}
      {b.action === "wipe_data" && (
        <p className="mt-1 text-xs text-muted-foreground">
          Removed: {wipeGroups(b.detail?.groups)}
          {typeof b.detail?.total_rows === "number"
            ? ` (${b.detail.total_rows.toLocaleString()} records)`
            : ""}
        </p>
      )}
    </li>
  );
}

function ItemList({ burst, items }: { burst: ActivityBurst; items: ActivityItem[] }) {
  return (
    <ul className="mt-2 divide-y divide-border border-t border-border">
      {items.map((it, i) => (
        <li key={it.id ?? i} className="space-y-1 py-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="min-w-0 break-words">
              {it.label ?? `${recordName(burst.entity_type)} ${it.id ? it.id.slice(0, 8) : ""}`}
            </span>
            {it.id && (
              <span className="font-mono text-[11px] text-muted-foreground">{it.id.slice(0, 8)}</span>
            )}
          </div>

          {it.changes && Object.keys(it.changes).length > 0 && (
            <dl className="grid grid-cols-1 gap-x-3 gap-y-0.5 text-xs sm:grid-cols-[10rem_minmax(0,1fr)]">
              {Object.entries(it.changes).map(([field, [before, after]]) => (
                <div key={field} className="contents">
                  <dt className="text-muted-foreground">{fieldName(field)}</dt>
                  <dd className="break-words">
                    <span className="text-muted-foreground line-through">{formatValue(before)}</span>
                    {" → "}
                    <span className="font-medium">{formatValue(after)}</span>
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {it.snapshot && (
            <dl className="grid grid-cols-1 gap-x-3 gap-y-0.5 text-xs sm:grid-cols-[10rem_minmax(0,1fr)]">
              {visibleFields(it.snapshot).map(([field, value]) => (
                <div key={field} className="contents">
                  <dt className="text-muted-foreground">{fieldName(field)}</dt>
                  <dd className="break-words">{formatValue(value)}</dd>
                </div>
              ))}
            </dl>
          )}
        </li>
      ))}
    </ul>
  );
}
