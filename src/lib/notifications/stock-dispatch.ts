import "server-only";
import { createServiceRoleClient } from "@/lib/admin/service-client";
import { siteUrl } from "@/lib/billing/gateway";
import { sendEmail } from "@/lib/email/send";
import {
  StockAlertEmail,
  type StockAlertLine,
} from "@/lib/email/templates/stock-alert";
import {
  isLevelEnabled,
  normaliseEmail,
  STOCK_ALERT_HEADLINES,
} from "@/lib/notifications/stock-alerts";
import { formatStock, formatStockFull } from "@/lib/units";
import type {
  NotificationPrefs,
  Product,
  ProductUnit,
  StockAlertEvent,
  StockAlertLevel,
  StockNotificationRecipient,
} from "@/types/database";

/**
 * Stock alert dispatcher — the drain half of the outbox.
 * ─────────────────────────────────────────────────────────────────────────────
 * The trigger on `inventory` decides *whether* something is worth saying; this
 * decides *who hears it and in what shape*. Keeping the policy here rather
 * than in PL/pgSQL is deliberate: an org toggling alerts off, or changing its
 * recipient list, must not require a migration, and this half is the half
 * that will keep changing.
 *
 * Batching is the other half of "don't spam them". Events are grouped into
 * one email per (organisation, branch, level) — a delivery that empties six
 * lines off the shelf produces one mail listing six products, not six mails.
 *
 * Every claimed event ends in a terminal state or goes back to pending for
 * another attempt. Nothing is left mid-flight, because the next run's
 * reclaim window would only pick it up again.
 */

export type DispatchSummary = {
  remindersQueued: number;
  claimed: number;
  emailsSent: number;
  emailsFailed: number;
  eventsSent: number;
  eventsSkipped: number;
  eventsRetried: number;
};

/** Products listed in full before the email switches to "…and N more". */
const MAX_LINES_PER_EMAIL = 25;

/** Resend caps a single send at 50 addresses; we never get near it in practice. */
const MAX_RECIPIENTS = 50;

type Service = ReturnType<typeof createServiceRoleClient>;

export async function dispatchStockAlerts(
  options: { limit?: number } = {}
): Promise<DispatchSummary> {
  const service = createServiceRoleClient();
  const summary: DispatchSummary = {
    remindersQueued: 0,
    claimed: 0,
    emailsSent: 0,
    emailsFailed: 0,
    eventsSent: 0,
    eventsSkipped: 0,
    eventsRetried: 0,
  };

  // 1. Re-queue episodes still unresolved past each org's repeat window. Runs
  //    before the claim so a reminder queued now goes out in this same pass.
  const { data: reminders, error: reminderError } = await service.rpc(
    "enqueue_stock_alert_reminders"
  );
  if (reminderError) {
    console.error("[stock-alerts] reminder sweep failed", reminderError);
  } else {
    summary.remindersQueued = Number(reminders ?? 0);
  }

  // 2. Claim a batch. SKIP LOCKED inside the RPC means an overlapping run —
  //    a manual trigger landing on top of the schedule — takes different rows
  //    rather than double-sending these.
  const { data: claimed, error: claimError } = await service.rpc(
    "claim_stock_alert_events",
    { p_limit: options.limit ?? 500 }
  );
  if (claimError) {
    console.error("[stock-alerts] claim failed", claimError);
    return summary;
  }

  const events = (claimed ?? []) as StockAlertEvent[];
  summary.claimed = events.length;
  if (events.length === 0) return summary;

  const ctx = await loadContext(service, events);

  // 3. org → "branch|level" → events. Five lookups fed the whole batch, so
  //    grouping is pure in-memory work from here down.
  const byOrg = new Map<string, Map<string, StockAlertEvent[]>>();
  for (const event of events) {
    const orgGroups = byOrg.get(event.org_id) ?? new Map();
    const key = `${event.branch_id}|${event.level}`;
    const bucket = orgGroups.get(key) ?? [];
    bucket.push(event);
    orgGroups.set(key, bucket);
    byOrg.set(event.org_id, orgGroups);
  }

  for (const [orgId, groups] of byOrg) {
    const org = ctx.orgs.get(orgId);
    const prefs = org?.prefs;

    for (const [key, bucket] of groups) {
      const [branchId, level] = key.split("|") as [string, StockAlertLevel];
      const ids = bucket.map((e) => e.id);

      // Alerts this org has switched off. Marked skipped rather than left
      // pending: they would otherwise sit in the queue and all fire at once
      // the day someone switches the toggle back on.
      if (!org || !isLevelEnabled(prefs, level)) {
        await complete(
          service,
          ids,
          "skipped",
          null,
          org ? "Alert type disabled" : "Organisation no longer available"
        );
        summary.eventsSkipped += ids.length;
        continue;
      }

      const recipients = resolveRecipients(
        ctx.recipients.get(orgId) ?? [],
        branchId,
        level,
        prefs,
        ctx.ownerEmails.get(orgId) ?? null
      );

      if (recipients.length === 0) {
        await complete(
          service,
          ids,
          "skipped",
          null,
          "No recipient configured for this alert"
        );
        summary.eventsSkipped += ids.length;
        continue;
      }

      const outcome = await sendBatch({
        service,
        ctx,
        orgId,
        branchId,
        level,
        events: bucket,
        recipients,
      });

      if (outcome.ok) {
        await complete(service, ids, "sent", outcome.notificationId, null);
        summary.emailsSent += outcome.delivered;
        summary.eventsSent += ids.length;
      } else {
        // Back to pending; complete_stock_alert_events promotes it to a
        // terminal failure once the attempt budget is spent.
        await complete(service, ids, "retry", outcome.notificationId, outcome.error);
        summary.emailsFailed += 1;
        summary.eventsRetried += ids.length;
      }
    }
  }

  return summary;
}

// ─── Recipients ─────────────────────────────────────────────────────────────

/**
 * Three tiers, most specific first:
 *   1. the org's configured recipient list, filtered to this branch and level
 *   2. the single `notification_email` from settings (pre-00083 behaviour)
 *   3. the account owner
 *
 * Tier 2 and 3 are why an org that has never opened the settings page still
 * gets told its shelves are empty. Tier 1 is what lets it route procurement
 * alerts to procurement and branch alerts to that branch's manager.
 */
export function resolveRecipients(
  configured: StockNotificationRecipient[],
  branchId: string,
  level: StockAlertLevel,
  prefs: Partial<NotificationPrefs> | null | undefined,
  ownerEmail: string | null
): string[] {
  const matching = configured.filter(
    (r) =>
      r.is_active &&
      (r.branch_id === null || r.branch_id === undefined || r.branch_id === branchId) &&
      (level === "low_stock" ? r.notify_low_stock : r.notify_out_of_stock)
  );

  const pool =
    matching.length > 0
      ? matching.map((r) => r.email)
      : [prefs?.notification_email ?? "", ownerEmail ?? ""];

  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of pool) {
    const email = normaliseEmail(raw ?? "");
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
    if (out.length >= MAX_RECIPIENTS) break;
  }
  // Tiers 2 and 3 are a fallback chain, not a list: the owner only hears
  // about it when no explicit notification address is set.
  return matching.length > 0 ? out : out.slice(0, 1);
}

// ─── Sending ────────────────────────────────────────────────────────────────

type SendOutcome = {
  ok: boolean;
  delivered: number;
  notificationId: string | null;
  error: string | null;
};

async function sendBatch(args: {
  service: Service;
  ctx: Context;
  orgId: string;
  branchId: string;
  level: StockAlertLevel;
  events: StockAlertEvent[];
  recipients: string[];
}): Promise<SendOutcome> {
  const { service, ctx, orgId, branchId, level, events, recipients } = args;
  const org = ctx.orgs.get(orgId);
  const businessName = org?.name ?? "Your business";
  const branchName = ctx.branches.get(branchId) ?? null;

  // Worst first: within one email, the products furthest below their
  // threshold are the ones a manager should act on first.
  const ordered = [...events].sort((a, b) => Number(a.quantity) - Number(b.quantity));
  const lines = ordered.slice(0, MAX_LINES_PER_EMAIL).map((e) => toLine(e, ctx));
  const overflowCount = Math.max(0, ordered.length - lines.length);
  const total = ordered.length;

  const subject =
    total === 1
      ? `${STOCK_ALERT_HEADLINES[level]}: ${lines[0]?.productName ?? "product"}${
          branchName ? ` (${branchName})` : ""
        }`
      : `${STOCK_ALERT_HEADLINES[level]}: ${total} products${
          branchName ? ` at ${branchName}` : ""
        }`;

  const sentAt = new Date().toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const template = StockAlertEmail({
    level,
    businessName,
    branchName,
    lines,
    overflowCount,
    sentAt,
    inventoryUrl: `${siteUrl()}/inventory`,
    settingsUrl: `${siteUrl()}/settings/notifications`,
  });

  // One send per address rather than one send with everyone in `to`. The
  // recipient list can legitimately include a supplier, and a supplier has no
  // business seeing the other suppliers' addresses. It also means one bad
  // address can't take the whole batch down with it.
  const errors: string[] = [];
  let delivered = 0;
  let messageId: string | null = null;

  for (const to of recipients) {
    const result = await sendEmail({
      to,
      subject,
      template,
      tags: [
        { name: "category", value: "inventory" },
        { name: "type", value: level },
      ],
    });
    if (result.ok) {
      delivered += 1;
      messageId ??= result.id;
    } else {
      errors.push(`${to}: ${result.error}`);
    }
  }

  const ok = delivered > 0;
  const error = errors.length > 0 ? errors.join("; ").slice(0, 1000) : null;

  const { data: logged } = await service
    .from("stock_notifications")
    .insert({
      org_id: orgId,
      branch_id: branchId,
      level,
      recipients,
      product_count: total,
      subject,
      status: ok ? "sent" : "failed",
      provider_message_id: messageId,
      error,
    })
    .select("id")
    .maybeSingle();

  return {
    ok,
    delivered,
    notificationId: (logged?.id as string | undefined) ?? null,
    error,
  };
}

/**
 * Render one product row in the shop's own units. Stock is stored in base
 * units everywhere (00080), so a pharmacy that counts in boxes must not be
 * emailed a packet figure it then has to divide by four in its head.
 */
function toLine(event: StockAlertEvent, ctx: Context): StockAlertLine {
  const product = ctx.products.get(event.product_id);
  const units = ctx.units.get(event.product_id) ?? [];
  const fallback: { unit: string } = { unit: "each" };
  const forUnits = product ?? fallback;

  return {
    productName: product?.name ?? "Unknown product",
    variantName: event.variant_id ? ctx.variants.get(event.variant_id) ?? null : null,
    stockDisplay: formatStockFull(Number(event.quantity), forUnits, units),
    reorderDisplay: formatStock(Number(event.reorder_point), forUnits, units),
    status: event.level,
  };
}

async function complete(
  service: Service,
  ids: string[],
  status: "sent" | "skipped" | "retry",
  notificationId: string | null,
  error: string | null
): Promise<void> {
  const { error: rpcError } = await service.rpc("complete_stock_alert_events", {
    p_ids: ids,
    p_status: status,
    p_notification_id: notificationId,
    p_error: error,
  });
  if (rpcError) {
    // The rows stay in 'processing' and the next run's reclaim window returns
    // them to the queue, so this is loud but not lossy.
    console.error("[stock-alerts] complete failed", rpcError);
  }
}

// ─── Context loading ────────────────────────────────────────────────────────

type Context = {
  orgs: Map<string, { name: string; prefs: Partial<NotificationPrefs> }>;
  branches: Map<string, string>;
  products: Map<string, Pick<Product, "name" | "unit">>;
  units: Map<string, ProductUnit[]>;
  variants: Map<string, string>;
  recipients: Map<string, StockNotificationRecipient[]>;
  ownerEmails: Map<string, string>;
};

/**
 * Six queries for the whole batch, whatever its size. Everything the emails
 * need is keyed by id up front rather than fetched per event — a stock take
 * that flips 300 products must not turn into 300 round trips.
 */
async function loadContext(
  service: Service,
  events: StockAlertEvent[]
): Promise<Context> {
  const orgIds = unique(events.map((e) => e.org_id));
  const branchIds = unique(events.map((e) => e.branch_id));
  const productIds = unique(events.map((e) => e.product_id));
  const variantIds = unique(
    events.map((e) => e.variant_id).filter((v): v is string => Boolean(v))
  );

  const [orgRows, branchRows, productRows, unitRows, variantRows, recipientRows] =
    await Promise.all([
      service.from("organisations").select("id, name, settings").in("id", orgIds),
      service.from("branches").select("id, name").in("id", branchIds),
      service.from("products").select("id, name, unit").in("id", productIds),
      service
        .from("product_units")
        .select("*")
        .in("product_id", productIds)
        .eq("is_active", true),
      variantIds.length
        ? service.from("product_variants").select("id, name").in("id", variantIds)
        : Promise.resolve({ data: [] as { id: string; name: string }[] }),
      service
        .from("stock_notification_recipients")
        .select("*")
        .in("org_id", orgIds)
        .eq("is_active", true),
    ]);

  const orgs = new Map<string, { name: string; prefs: Partial<NotificationPrefs> }>();
  for (const row of (orgRows.data ?? []) as Array<{
    id: string;
    name: string | null;
    settings: { notifications?: Partial<NotificationPrefs> } | null;
  }>) {
    orgs.set(row.id, {
      name: row.name ?? "Your business",
      prefs: row.settings?.notifications ?? {},
    });
  }

  const recipients = new Map<string, StockNotificationRecipient[]>();
  for (const row of (recipientRows.data ?? []) as StockNotificationRecipient[]) {
    const list = recipients.get(row.org_id) ?? [];
    list.push(row);
    recipients.set(row.org_id, list);
  }

  // Owner lookup only for orgs that will actually need the fallback — one
  // extra query, and only when somebody has configured nothing at all.
  const needOwner = orgIds.filter(
    (id) => !(recipients.get(id)?.length) && !orgs.get(id)?.prefs?.notification_email
  );
  const ownerEmails = await loadOwnerEmails(service, needOwner);

  const units = new Map<string, ProductUnit[]>();
  for (const row of (unitRows.data ?? []) as ProductUnit[]) {
    const list = units.get(row.product_id) ?? [];
    list.push(row);
    units.set(row.product_id, list);
  }

  return {
    orgs,
    branches: new Map(
      ((branchRows.data ?? []) as Array<{ id: string; name: string }>).map((b) => [
        b.id,
        b.name,
      ])
    ),
    products: new Map(
      (
        (productRows.data ?? []) as Array<{
          id: string;
          name: string;
          unit: string;
        }>
      ).map((p) => [p.id, { name: p.name, unit: p.unit }])
    ),
    units,
    variants: new Map(
      ((variantRows.data ?? []) as Array<{ id: string; name: string }>).map((v) => [
        v.id,
        v.name,
      ])
    ),
    recipients,
    ownerEmails,
  };
}

/** Owner per org: the `Owner` profile, else the earliest-created one. */
async function loadOwnerEmails(
  service: Service,
  orgIds: string[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (orgIds.length === 0) return map;

  const { data } = await service
    .from("profiles")
    .select("org_id, email, role, created_at")
    .in("org_id", orgIds)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  const locked = new Set<string>();
  for (const row of (data ?? []) as Array<{
    org_id: string;
    email: string | null;
    role: string | null;
  }>) {
    if (!row.email) continue;
    if (!map.has(row.org_id)) map.set(row.org_id, row.email);
    if (row.role?.toLowerCase() === "owner" && !locked.has(row.org_id)) {
      map.set(row.org_id, row.email);
      locked.add(row.org_id);
    }
  }
  return map;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
