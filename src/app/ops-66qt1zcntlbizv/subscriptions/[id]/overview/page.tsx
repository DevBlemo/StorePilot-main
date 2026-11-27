import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { loadTenantViewerContext } from "@/lib/admin/tenant-viewer";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { SessionRequired } from "@/components/admin/session-required";
import { adminPath } from "@/lib/admin/paths";

/**
 * The organisation at a glance — the same figures the tenant sees on their
 * own dashboard.
 *
 * Every number comes from `admin_org_metrics`, which defines them in SQL
 * once. Recomputing them here in TypeScript would let the admin's revenue
 * drift from the tenant's, and two dashboards disagreeing about the same
 * day's takings is worse than one of them staying silent: after that,
 * neither can be trusted.
 */

type Metrics = {
  sales: {
    order_count: number;
    total_revenue: number;
    subtotal: number;
    discounts: number;
    tax: number;
    avg_order_value: number;
    items_sold: number;
  };
  refunds: {
    refunded_orders: number;
    refunded_value: number;
    voided_orders: number;
    draft_orders: number;
    refunded_payments: number;
  };
  catalog: { products_total: number; products_active: number; products_tracked: number };
  stock: {
    inventory_lines: number;
    total_units: number;
    stock_value_cost: number;
    out_of_stock: number;
    low_stock: number;
  };
  people: { customers: number; staff: number; branches: number; open_shifts: number };
  money: {
    payments_settled: number;
    payments_count: number;
    by_method: Record<string, number>;
    invoices_outstanding: number;
  };
};

/**
 * Selectable reporting window.
 *
 * Defaults to all time, deliberately. The tenant's own Orders page is
 * unfiltered, so anything shorter here makes the admin and the customer
 * quote different revenue for the same account — which reads as a bug in the
 * platform rather than as two different questions, and is exactly what a
 * support call cannot afford. Narrowing is a choice the admin makes, not one
 * made for them.
 */
const RANGES = [
  { key: "all", label: "All time", days: null },
  { key: "30", label: "30 days", days: 30 },
  { key: "90", label: "90 days", days: 90 },
  { key: "365", label: "12 months", days: 365 },
] as const;

function resolveRange(raw: string | undefined): (typeof RANGES)[number] {
  return RANGES.find((r) => r.key === raw) ?? RANGES[0];
}

/**
 * Fetch the figures.
 *
 * Kept out of the component body because reading the clock is impure, and a
 * component that does it is one the framework may not re-run when it should.
 */
async function loadMetrics(
  supabase: Awaited<ReturnType<typeof loadTenantViewerContext>>["supabase"],
  orgId: string,
  days: number | null
): Promise<{ metrics: Metrics | null; loadError: string | null }> {
  const now = Date.now();
  const { data, error } = await supabase.rpc("admin_org_metrics", {
    p_org_id: orgId,
    // "All time" reaches back further than any record can exist rather than
    // being a separate code path, so there is one query shape to reason about.
    p_from: new Date(days === null ? 0 : now - days * 86_400_000).toISOString(),
    p_to: new Date(now).toISOString(),
  });
  // Surfaced rather than swallowed: an empty dashboard that silently means
  // "the call failed" is the exact failure this surface just spent two
  // migrations escaping.
  if (error) return { metrics: null, loadError: error.message };
  return { metrics: data as Metrics, loadError: null };
}

export default async function OrgOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ range?: string }>;
}) {
  const { id } = await params;
  const ctx = await loadTenantViewerContext(id);
  const range = resolveRange((await searchParams).range);

  const { metrics, loadError } = ctx.sessionActive
    ? await loadMetrics(ctx.supabase, ctx.orgId, range.days)
    : { metrics: null, loadError: null };

  const money = (n: number) =>
    Number(n ?? 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const count = (n: number) => Number(n ?? 0).toLocaleString();

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={ctx.subscriptionId}
        orgName={ctx.orgName}
        orgSlug={ctx.orgSlug}
        active="overview"
        sessionActive={ctx.sessionActive}
      />

      {!ctx.sessionActive ? (
        <SessionRequired subscriptionId={ctx.subscriptionId} subject="business figures" />
      ) : loadError ? (
        <Card className="border-destructive/30 bg-danger-subtle">
          <CardContent className="p-6 text-sm">
            <p className="font-medium text-destructive">Couldn&apos;t load metrics</p>
            <p className="mt-1 text-muted-foreground">{loadError}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              If this mentions <code>admin_org_metrics</code>, migration 00074
              has not been applied to this database.
            </p>
          </CardContent>
        </Card>
      ) : !metrics ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            No figures returned for this organisation.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* The period is a control rather than a caption. A revenue figure
              that silently covers a different span than the tenant's own
              screen reads as the platform disagreeing with itself. */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Trading period:</span>
            {RANGES.map((r) => (
              <Link
                key={r.key}
                href={adminPath(`/subscriptions/${ctx.subscriptionId}/overview${
                  r.key === "all" ? "" : `?range=${r.key}`
                }`)}
                className={`rounded-md border px-2.5 py-2 text-xs transition-colors sm:py-1 ${
                  r.key === range.key
                    ? "border-primary bg-primary/10 font-medium text-foreground"
                    : "text-muted-foreground hover:bg-accent/40"
                }`}
              >
                {r.label}
              </Link>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Sales and money figures cover{" "}
            <span className="font-medium text-foreground">
              {range.days === null ? "all time" : `the last ${range.days} days`}
            </span>
            . Stock, catalogue and people are current rather than windowed —
            what is on the shelf now does not belong to a reporting period.
          </p>

          {/* ── Sales ── */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-muted-foreground">Sales</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Total revenue" value={money(metrics.sales.total_revenue)} emphasis />
              <Stat label="Orders" value={count(metrics.sales.order_count)} />
              <Stat label="Average order value" value={money(metrics.sales.avg_order_value)} />
              <Stat label="Items sold" value={count(metrics.sales.items_sold)} />
              <Stat label="Discounts given" value={money(metrics.sales.discounts)} />
              <Stat label="Tax collected" value={money(metrics.sales.tax)} />
              <Stat
                label="Refunded"
                value={money(metrics.refunds.refunded_value)}
                sub={`${count(metrics.refunds.refunded_orders)} orders`}
                tone={metrics.refunds.refunded_orders > 0 ? "warn" : undefined}
              />
              <Stat
                label="Voided / draft"
                value={`${count(metrics.refunds.voided_orders)} / ${count(metrics.refunds.draft_orders)}`}
              />
            </div>
          </section>

          {/* ── Stock ── */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-muted-foreground">
              Stock &amp; catalogue
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Products tracked" value={count(metrics.catalog.products_tracked)}
                sub={`${count(metrics.catalog.products_active)} active of ${count(metrics.catalog.products_total)}`} />
              <Stat label="Total units on hand" value={count(metrics.stock.total_units)} />
              <Stat label="Stock value (at cost)" value={money(metrics.stock.stock_value_cost)} />
              <Stat label="Inventory lines" value={count(metrics.stock.inventory_lines)} />
              <Stat
                label="Low stock"
                value={count(metrics.stock.low_stock)}
                tone={metrics.stock.low_stock > 0 ? "warn" : undefined}
              />
              <Stat
                label="Out of stock"
                value={count(metrics.stock.out_of_stock)}
                tone={metrics.stock.out_of_stock > 0 ? "bad" : undefined}
              />
            </div>
          </section>

          {/* ── Money ── */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-muted-foreground">Money</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Payments settled" value={money(metrics.money.payments_settled)}
                sub={`${count(metrics.money.payments_count)} payments`} />
              <Stat
                label="Invoices outstanding"
                value={money(metrics.money.invoices_outstanding)}
                tone={Number(metrics.money.invoices_outstanding) > 0 ? "warn" : undefined}
              />
              <Stat label="Refunded payments" value={count(metrics.refunds.refunded_payments)} />
              <Stat label="Open shifts" value={count(metrics.people.open_shifts)} />
            </div>

            {Object.keys(metrics.money.by_method ?? {}).length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">How it was tendered</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-3">
                  {Object.entries(metrics.money.by_method).map(([method, amount]) => (
                    <div key={method} className="rounded-md border px-3 py-2">
                      <p className="text-xs capitalize text-muted-foreground">
                        {method.replace(/_/g, " ")}
                      </p>
                      <p className="text-sm font-semibold tabular-nums">{money(amount)}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </section>

          {/* ── People ── */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-muted-foreground">People</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <Stat label="Customers" value={count(metrics.people.customers)} />
              <Stat label="Staff" value={count(metrics.people.staff)} />
              <Stat label="Branches" value={count(metrics.people.branches)} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
  emphasis,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "warn" | "bad";
  emphasis?: boolean;
}) {
  return (
    <Card
      className={
        tone === "bad"
          ? "border-destructive/40"
          : tone === "warn"
            ? "border-warning/30"
            : undefined
      }
    >
      <CardContent className="p-4">
        <p className="type-label text-muted-foreground">{label}</p>
        <p
          className={`mt-1 tabular-nums font-semibold ${
            emphasis ? "text-3xl" : "text-2xl"
          }`}
        >
          {value}
        </p>
        {sub && (
          <Badge variant="outline" className="mt-1.5 text-[10px] font-normal">
            {sub}
          </Badge>
        )}
      </CardContent>
    </Card>
  );
}
