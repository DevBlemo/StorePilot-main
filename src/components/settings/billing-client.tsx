"use client";

import { Check, CreditCard, Crown, Rocket, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { useAuthStore } from "@/stores/auth-store";
import { PLAN_LIMITS } from "@/constants/defaults";
import type { OrgPlan } from "@/types/database";

type Plan = {
  key: OrgPlan;
  name: string;
  priceMonthly: string;
  icon: LucideIcon;
  highlight: string;
  features: string[];
};

const PLANS: Plan[] = [
  {
    key: "starter",
    name: "Starter",
    priceMonthly: "Free",
    icon: Rocket,
    highlight: "For single-location businesses getting started.",
    features: [
      `Up to ${PLAN_LIMITS.starter.max_users} users`,
      `Up to ${PLAN_LIMITS.starter.max_products.toLocaleString()} products`,
      `${PLAN_LIMITS.starter.max_branches} branch`,
      "POS + back office",
      "Email support",
    ],
  },
  {
    key: "growth",
    name: "Growth",
    priceMonthly: "GH₵ 299/mo",
    icon: Zap,
    highlight: "Scale up with multi-branch and advanced features.",
    features: [
      `Up to ${PLAN_LIMITS.growth.max_users} users`,
      `Up to ${PLAN_LIMITS.growth.max_products.toLocaleString()} products`,
      `Up to ${PLAN_LIMITS.growth.max_branches} branches`,
      "Loyalty + credit management",
      "Priority support",
    ],
  },
  {
    key: "enterprise",
    name: "Enterprise",
    priceMonthly: "Custom",
    icon: Crown,
    highlight: "Large operations, custom workflows, and dedicated support.",
    features: [
      `Up to ${PLAN_LIMITS.enterprise.max_users} users`,
      `Up to ${PLAN_LIMITS.enterprise.max_products.toLocaleString()} products`,
      `Up to ${PLAN_LIMITS.enterprise.max_branches} branches`,
      "WhatsApp integration",
      "Dedicated account manager",
      "SLA & on-prem deploy options",
    ],
  },
];

export function BillingClient() {
  const org = useAuthStore((s) => s.organisation);
  if (!org) return null;

  const currentPlan = org.plan;

  return (
    <div>
      <SettingsPageHeader
        title="Billing & Plan"
        description="Your current plan, usage limits, and upgrade options."
      />

      <div className="space-y-4">
        {/* Current plan card */}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                  <CreditCard className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-base capitalize">
                    {currentPlan} Plan
                  </CardTitle>
                  <CardDescription>
                    Active since{" "}
                    {new Date(org.created_at).toLocaleDateString("en-GH", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </CardDescription>
                </div>
              </div>
              <Badge variant="success" className="capitalize">
                {currentPlan}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-3">
              <UsageTile
                label="Branches"
                value={org.features.max_branches}
              />
              <UsageTile
                label="Users"
                value={org.features.max_users}
              />
              <UsageTile
                label="Products"
                value={org.features.max_products}
              />
            </div>

            <Separator className="my-4" />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                Billing is handled outside the app today. Contact support to
                change plans or view invoices.
              </p>
              <Button size="sm" variant="outline" disabled>
                View Invoices (soon)
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Plan comparison */}
        <div>
          <h2 className="mb-3 text-sm font-semibold text-foreground">
            Compare Plans
          </h2>
          <div className="grid gap-3 lg:grid-cols-3">
            {PLANS.map((p) => {
              const isCurrent = p.key === currentPlan;
              return (
                <Card
                  key={p.key}
                  className={
                    isCurrent ? "border-primary/60" : undefined
                  }
                >
                  <CardHeader>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <p.icon className="h-5 w-5 text-primary" />
                        <CardTitle className="text-base">{p.name}</CardTitle>
                      </div>
                      {isCurrent && (
                        <Badge variant="success" className="text-[10px]">
                          Current
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-2xl font-bold">{p.priceMonthly}</p>
                    <CardDescription>{p.highlight}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-2 text-sm">
                      {p.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="h-4 w-4 mt-0.5 shrink-0 text-primary" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                    <Button
                      size="sm"
                      className="mt-4 w-full"
                      variant={isCurrent ? "outline" : "default"}
                      disabled
                    >
                      {isCurrent ? "Current plan" : "Contact sales"}
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function UsageTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-input p-3">
      <p className="type-label text-muted-foreground">{label} limit</p>
      <p className="mt-1 text-xl font-semibold tracking-tight">{value.toLocaleString()}</p>
    </div>
  );
}
