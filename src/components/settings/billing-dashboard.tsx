"use client";

import { useMemo } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Pause,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UsageGrid } from "@/components/settings/usage-grid";
import { BranchPlansList } from "@/components/settings/branch-plans-list";
import {
  PricingPlans,
  type PricingPlanView,
} from "@/components/billing/pricing-plans";
import { formatCapabilityValue } from "@/lib/billing/public-plans-shared";
import type { BillingSnapshot } from "@/lib/billing/queries";
import type { ResolvedCapability } from "@/lib/capabilities/types";

export function BillingDashboard({
  snapshot,
  canManage,
}: {
  snapshot: BillingSnapshot;
  canManage: boolean;
}) {
  const {
    subscription,
    plan,
    allPlans,
    capabilities,
    planCapabilities,
    resolved,
    branches,
    branchSubscriptions,
    overrides,
  } = snapshot;

  // Build a quota-only slice of resolved capabilities for the usage grid.
  const quotaResolutions = useMemo<ResolvedCapability[]>(() => {
    return capabilities
      .filter((c) => c.type === "quota")
      .map((c) => resolved[c.key])
      .filter((r): r is ResolvedCapability => Boolean(r));
  }, [capabilities, resolved]);

  // Are any quotas currently over-limit? Drives the downgrade-grace banner.
  const overLimit = quotaResolutions.filter((r) => r.usage?.over_limit);
  const inGrace = subscription.status === "past_due";

  // Self-serve plan changes ALWAYS go through paid checkout — never a free
  // switch. A regular user (even an Owner/Admin) must pay for the selected
  // plan before it activates; only platform admins can change a plan manually.
  // Preserve the current billing cycle so checkout preselects it.
  const currentCycle: "monthly" | "yearly" =
    (subscription.metadata as { billing_cycle?: string } | null)
      ?.billing_cycle === "yearly"
      ? "yearly"
      : "monthly";
  const currentPriceCents = plan?.monthly_price_cents ?? 0;

  // Which plan wears the "Most popular" badge — an explicit metadata flag, else
  // the second tier by sort order (matches the marketing + subscription pages).
  const featuredCode =
    allPlans.find(
      (p) => (p.metadata as { featured?: boolean } | null)?.featured
    )?.code ?? allPlans[1]?.code;

  // Normalise the org's plans into the shared pricing view (features derived
  // from plan_capabilities, same look as everywhere else).
  const planViews = useMemo<PricingPlanView[]>(() => {
    return allPlans.map((p) => {
      const caps = planCapabilities.filter((pc) => pc.plan_id === p.id);
      const features = capabilities
        .filter((c) => {
          const value = caps.find((pc) => pc.capability_key === c.key)?.value;
          if (c.type === "boolean") return value === true;
          if (c.type === "quota") {
            const n = typeof value === "number" ? value : Number(value);
            return !Number.isNaN(n) && n !== 0;
          }
          return value !== undefined && value !== null;
        })
        .slice(0, 6)
        .map((c) => {
          const value = caps.find((pc) => pc.capability_key === c.key)?.value;
          if (c.type === "boolean") return c.label;
          return formatCapabilityValue(c, value) ?? c.label;
        });
      return {
        id: p.id,
        code: p.code,
        label: p.label,
        description: p.description,
        currency: p.currency,
        monthlyPriceCents: p.monthly_price_cents,
        yearlyPriceCents: p.yearly_price_cents,
        features,
        featured: p.code === featuredCode,
      };
    });
  }, [allPlans, planCapabilities, capabilities, featuredCode]);

  return (
    <div className="space-y-6">
      {/* Status banners */}
      {inGrace && (
        <Banner
          tone="warn"
          icon={<AlertTriangle className="h-5 w-5 text-warning" />}
          title="Your subscription is past due"
          body={
            subscription.grace_until ? (
              <>
                You&apos;re in a grace period until{" "}
                <span className="font-medium">
                  {new Date(subscription.grace_until).toLocaleDateString()}
                </span>
                . Capabilities stay live but new features won&apos;t unlock
                until billing is resolved.
              </>
            ) : (
              "Capabilities are still active during the grace window. Please update billing soon."
            )
          }
        />
      )}

      {overLimit.length > 0 && (
        <Banner
          tone="warn"
          icon={<AlertTriangle className="h-5 w-5 text-warning" />}
          title={`${overLimit.length} quota${overLimit.length === 1 ? "" : "s"} over the current plan limit`}
          body={
            <>
              Existing data is preserved, but you can&apos;t add new entries to{" "}
              {overLimit.map((r, i) => (
                <span key={r.capability_key}>
                  {i > 0 && ", "}
                  <span className="font-medium">
                    {capabilityLabel(r.capability_key, capabilities)}
                  </span>
                </span>
              ))}{" "}
              until usage drops below the limit or you upgrade.
            </>
          }
        />
      )}

      {/* Current plan card */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                <CreditCard className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <CardTitle className="text-base">
                  {plan?.label ?? "(plan removed)"}
                </CardTitle>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {plan?.description ?? "Not set"}
                </p>
                <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                  code: {plan?.code ?? "N/A"}
                </div>
              </div>
            </div>
            <StatusBadge status={subscription.status} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 text-sm sm:grid-cols-3">
            <Field
              label="Billing cycle"
              value={`${formatDate(subscription.current_period_start)} → ${formatDate(subscription.current_period_end)}`}
            />
            <Field
              label="Anchor day"
              value={`Day ${subscription.billing_anchor_day} of each month`}
            />
            <Field
              label="Price"
              value={
                plan?.monthly_price_cents
                  ? `${plan.currency} ${(plan.monthly_price_cents / 100).toLocaleString()}/mo`
                  : "N/A"
              }
            />
            {subscription.cancel_at_period_end && (
              <Field
                label="Cancels at period end"
                value="Renewal disabled"
                tone="warn"
              />
            )}
          </div>
        </CardContent>
      </Card>

      {/* Usage grid */}
      {quotaResolutions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Usage</CardTitle>
            <p className="text-xs text-muted-foreground">
              Live counts for every quota in your plan. Lifetime quotas (active
              branches, products, staff) reflect current totals; rolling quotas
              (e.g. invoices) reset on day{" "}
              <span className="font-mono">{subscription.billing_anchor_day}</span>{" "}
              each month.
            </p>
          </CardHeader>
          <CardContent>
            <UsageGrid
              resolutions={quotaResolutions}
              capabilities={capabilities}
            />
          </CardContent>
        </Card>
      )}

      {/* Active overrides */}
      {overrides.length > 0 && (
        <Card className="border-primary/30">
          <CardHeader>
            <CardTitle className="text-base">
              Bonus capabilities granted
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Special grants from support that take precedence over your plan.
            </p>
          </CardHeader>
          <CardContent className="space-y-2">
            {overrides.map((o) => (
              <div
                key={o.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm"
              >
                <Badge variant="outline" className="max-w-full break-all font-mono text-[11px]">
                  {o.capability_key}
                </Badge>
                <span>=</span>
                <span className="font-mono text-xs break-all">
                  {JSON.stringify(o.value)}
                </span>
                <span className="text-xs text-muted-foreground">
                  · {o.reason}
                </span>
                {o.expires_at && (
                  <span className="ml-auto text-xs text-muted-foreground">
                    until {formatDate(o.expires_at)}
                  </span>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Plans comparison */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Compare plans</CardTitle>
          <p className="text-xs text-muted-foreground">
            Upgrade any time. You&apos;ll complete payment for the plan you
            choose, and its features unlock the moment payment is confirmed.
          </p>
        </CardHeader>
        <CardContent>
          <PricingPlans
            plans={planViews}
            initialCycle={currentCycle}
            renderCta={({ plan, cycle }) => {
              const isCurrent = plan.id === subscription.plan_id;
              if (isCurrent) {
                return (
                  <Button size="sm" className="w-full" variant="outline" disabled>
                    Current plan
                  </Button>
                );
              }
              if (!canManage) {
                return (
                  <Button size="sm" className="w-full" disabled>
                    Owner/Admin only
                  </Button>
                );
              }
              if (plan.monthlyPriceCents == null) {
                return (
                  <Button asChild size="sm" className="w-full" variant="outline">
                    <Link href={`/contact?topic=enterprise&plan=${plan.code}`}>
                      Contact sales
                    </Link>
                  </Button>
                );
              }
              const isUpgrade =
                (plan.monthlyPriceCents ?? 0) > currentPriceCents;
              return (
                <Button
                  asChild
                  size="sm"
                  className="w-full"
                  variant={plan.featured ? "default" : "outline"}
                >
                  <Link href={`/checkout/${plan.code}?cycle=${cycle}`}>
                    {isUpgrade ? "Upgrade" : "Switch"} to {plan.label}
                  </Link>
                </Button>
              );
            }}
          />
        </CardContent>
      </Card>

      {/* Branch plans (admin only) */}
      {canManage && branches.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Branch plans</CardTitle>
            <p className="text-xs text-muted-foreground">
              Branches inherit the org plan by default. Override one to put a
              specific branch on a different tier, useful when a single
              location needs more (or fewer) features than the rest.
            </p>
          </CardHeader>
          <CardContent className="p-0">
            <BranchPlansList
              branches={branches}
              branchSubscriptions={branchSubscriptions}
              plans={allPlans}
              orgPlanId={subscription.plan_id}
              orgPlanLabel={plan?.label ?? "(org plan)"}
            />
          </CardContent>
        </Card>
      )}

    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case "active":
      return (
        <Badge variant="secondary" className="gap-1">
          <CheckCircle2 className="h-3 w-3" />
          Active
        </Badge>
      );
    case "trialing":
      // Legacy status (no trials are offered anymore); such orgs have full
      // access, so present them as Active.
      return (
        <Badge variant="secondary" className="gap-1">
          <CheckCircle2 className="h-3 w-3" />
          Active
        </Badge>
      );
    case "past_due":
      return (
        <Badge variant="destructive" className="gap-1">
          <AlertTriangle className="h-3 w-3" />
          Past due
        </Badge>
      );
    case "paused":
      return (
        <Badge variant="outline" className="gap-1">
          <Pause className="h-3 w-3" />
          Paused
        </Badge>
      );
    case "canceled":
      return (
        <Badge variant="outline" className="gap-1">
          <XCircle className="h-3 w-3" />
          Canceling
        </Badge>
      );
    case "expired":
      return (
        <Badge variant="destructive" className="gap-1">
          <XCircle className="h-3 w-3" />
          Expired
        </Badge>
      );
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
}

function Field({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  tone?: "default" | "warn";
}) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div
        className={`mt-0.5 ${tone === "warn" ? "text-warning" : "text-foreground"}`}
      >
        {value}
      </div>
    </div>
  );
}

function Banner({
  tone,
  icon,
  title,
  body,
}: {
  tone: "warn" | "info";
  icon: React.ReactNode;
  title: string;
  body: React.ReactNode;
}) {
  const colors =
    tone === "warn"
      ? "border-warning/40 bg-warning-subtle"
      : "border-primary/40 bg-accent";
  return (
    <div className={`flex items-start gap-3 rounded-lg border px-4 py-3 ${colors}`}>
      {icon}
      <div className="text-sm">
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return "N/A";
  return new Date(iso).toLocaleDateString();
}

function capabilityLabel(
  key: string,
  capabilities: BillingSnapshot["capabilities"]
): string {
  return capabilities.find((c) => c.key === key)?.label ?? key;
}
