/**
 * Activity trail — shared shapes and wording for the admin console's
 * Activity pages. The data comes from platform_activity_feed (every org,
 * metadata only) and org_activity_feed (one org, full detail, support
 * session required); see migration 00093.
 */

export type ActorKind = "staff" | "platform_admin" | "system";

/** One burst: a person doing one kind of change to one kind of record. */
export type ActivityBurst = {
  source: "tenant" | "platform";
  org_id?: string;
  org_name?: string;
  subscription_id?: string | null;
  actor_id: string | null;
  actor_kind: ActorKind;
  actor_name: string;
  actor_email: string | null;
  action: string;
  entity_type: string;
  row_count: number;
  started_at: string;
  ended_at: string;
  flagged: boolean;
  reason: string | null;
  detail: {
    groups?: string[];
    counts?: Record<string, number>;
    total_rows?: number;
    metadata?: Record<string, unknown>;
  } | null;
  items?: ActivityItem[] | null;
};

export type ActivityItem = {
  id?: string;
  at: string;
  label?: string;
  /** For edits: field → [before, after]. */
  changes?: Record<string, [unknown, unknown]>;
  /** For a single record added or deleted: the whole record. */
  snapshot?: Record<string, unknown>;
};

/**
 * Bursts by the same person in the same organisation within two minutes,
 * shown as one event. A wipe or an import touches a dozen tables at once;
 * reading that as twelve separate events hides what actually happened.
 */
export type ActivityEvent = {
  key: string;
  org_id?: string;
  org_name?: string;
  subscription_id?: string | null;
  actor_kind: ActorKind;
  actor_name: string;
  actor_email: string | null;
  started_at: string;
  ended_at: string;
  flagged: boolean;
  bursts: ActivityBurst[];
};

const CLUSTER_GAP_MS = 2 * 60_000;

/** `bursts` must be newest first, as both feeds return them. */
export function clusterEvents(bursts: ActivityBurst[]): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  for (const b of bursts) {
    const last = events[events.length - 1];
    if (
      last &&
      last.org_id === b.org_id &&
      last.bursts[0].actor_id === b.actor_id &&
      Date.parse(last.started_at) - Date.parse(b.ended_at) <= CLUSTER_GAP_MS
    ) {
      last.bursts.push(b);
      if (b.started_at < last.started_at) last.started_at = b.started_at;
      last.flagged ||= b.flagged;
      continue;
    }
    events.push({
      key: `${b.org_id ?? ""}-${b.actor_id ?? "system"}-${b.ended_at}-${b.entity_type}-${b.action}`,
      org_id: b.org_id,
      org_name: b.org_name,
      subscription_id: b.subscription_id,
      actor_kind: b.actor_kind,
      actor_name: b.actor_name,
      actor_email: b.actor_email,
      started_at: b.started_at,
      ended_at: b.ended_at,
      flagged: b.flagged,
      bursts: [b],
    });
  }
  // Within an event: what support did first (it explains the rest), then
  // the biggest changes.
  for (const e of events) {
    e.bursts.sort(
      (a, b) =>
        (a.source === "platform" ? 0 : 1) - (b.source === "platform" ? 0 : 1) ||
        b.row_count - a.row_count
    );
  }
  return events;
}

// ─── Wording ────────────────────────────────────────────────────────────────

const RECORDS: Record<string, [string, string]> = {
  products: ["product", "products"],
  product_variants: ["product variant", "product variants"],
  categories: ["category", "categories"],
  inventory: ["stock level", "stock levels"],
  inventory_batches: ["stock batch", "stock batches"],
  stock_adjustments: ["stock change", "stock changes"],
  stock_takes: ["stock count", "stock counts"],
  transfer_orders: ["branch transfer", "branch transfers"],
  purchase_orders: ["purchase order", "purchase orders"],
  purchase_order_items: ["purchase order line", "purchase order lines"],
  production_recipes: ["production recipe", "production recipes"],
  production_batches: ["production batch", "production batches"],
  suppliers: ["supplier", "suppliers"],
  customers: ["customer", "customers"],
  loyalty_ledger: ["loyalty entry", "loyalty entries"],
  orders: ["sale", "sales"],
  order_items: ["sale line", "sale lines"],
  payments: ["payment", "payments"],
  invoices: ["invoice", "invoices"],
  invoice_payments: ["invoice payment", "invoice payments"],
  promotions: ["promotion", "promotions"],
  expenses: ["expense", "expenses"],
  expense_categories: ["expense category", "expense categories"],
  expense_budgets: ["budget", "budgets"],
  recurring_expenses: ["recurring expense", "recurring expenses"],
  shifts: ["shift", "shifts"],
  cash_movements: ["cash movement", "cash movements"],
  time_clock_entries: ["clock-in", "clock-ins"],
  profiles: ["staff member", "staff members"],
  profile_branches: ["branch access", "branch access entries"],
  custom_roles: ["role", "roles"],
  branches: ["branch", "branches"],
  organisations: ["business setting", "business settings"],
};

export const RECORD_TYPES = Object.keys(RECORDS);

export function recordName(entityType: string, count = 1): string {
  const names = RECORDS[entityType];
  if (!names) return entityType.replace(/_/g, " ");
  return count === 1 ? names[0] : names[1];
}

const VERBS: Record<string, string> = {
  create: "Added",
  update: "Changed",
  delete: "Deleted",
};

/** "Deleted 152 products", "Wiped data", "Opened a support session". */
export function describeBurst(b: ActivityBurst): string {
  if (b.source === "platform") {
    if (b.action === "wipe_data") return "Wiped the business's data";
    if (b.entity_type === "support_session") {
      if (b.action === "open") return "Opened a support session";
      if (b.action === "close" || b.action === "end") return "Ended the support session";
    }
    return `${capitalise(b.action.replace(/_/g, " "))} ${b.entity_type.replace(/_/g, " ")}`;
  }
  const verb = VERBS[b.action] ?? capitalise(b.action.replace(/_/g, " "));
  const n = b.row_count;
  return `${verb} ${n === 1 ? "a" : n.toLocaleString()} ${recordName(b.entity_type, n)}`;
}

export const ACTOR_LABELS: Record<ActorKind, string> = {
  staff: "Staff",
  platform_admin: "Platform admin",
  system: "System",
};

const GROUP_LABELS: Record<string, string> = {
  sales: "sales",
  stock: "stock",
  catalogue: "products",
  customers: "customers",
  suppliers: "suppliers",
  finance: "finance",
  staff_activity: "shifts and time clock",
};

export function wipeGroups(groups: string[] | undefined): string {
  return (groups ?? []).map((g) => GROUP_LABELS[g] ?? g).join(", ");
}

// ─── Values ─────────────────────────────────────────────────────────────────

/** Fields never worth showing in a change list or a snapshot. */
const HIDDEN_FIELDS = new Set([
  "id",
  "org_id",
  "created_at",
  "updated_at",
  "search_vector",
  "fts",
]);

export function visibleFields(
  snapshot: Record<string, unknown>,
  max = 14
): [string, unknown][] {
  return Object.entries(snapshot)
    .filter(([k, v]) => !HIDDEN_FIELDS.has(k) && v !== null && v !== "" && !k.endsWith("_id"))
    .slice(0, max);
}

export function fieldName(key: string): string {
  return capitalise(key.replace(/_/g, " "));
}

export function formatValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "(empty)";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "object") {
    const s = JSON.stringify(v);
    return s.length > 80 ? `${s.slice(0, 77)}...` : s;
  }
  const s = String(v);
  return s.length > 80 ? `${s.slice(0, 77)}...` : s;
}

/** Ghana time, rendered on the server so it never shifts on hydration. */
export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: "Africa/Accra",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export const PERIODS = {
  "24h": { label: "24 hours", ms: 86_400_000 },
  "7d": { label: "7 days", ms: 7 * 86_400_000 },
  "30d": { label: "30 days", ms: 30 * 86_400_000 },
  "90d": { label: "90 days", ms: 90 * 86_400_000 },
} as const;

export type PeriodKey = keyof typeof PERIODS;

export function parsePeriod(v: string | undefined, fallback: PeriodKey): PeriodKey {
  return v && v in PERIODS ? (v as PeriodKey) : fallback;
}

/** True when the RPCs from 00093 aren't installed yet. */
export function isNotInstalled(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    /could not find the function/i.test(error.message ?? "")
  );
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
