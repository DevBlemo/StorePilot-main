"use client";

import { useState, useTransition } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  setBranchPlanAction,
  clearBranchPlanAction,
} from "@/lib/billing/actions";
import { toast } from "@/lib/toast";
import type { Branch, BranchSubscription, Plan } from "@/types/database";

const INHERIT = "__inherit__";

/**
 * Customer-facing per-branch plan picker. Mirrors the admin
 * BranchOverridesEditor but goes through the tenant_* RPCs (which check
 * org-admin role, not platform-admin) so customer admins can self-serve.
 */
export function BranchPlansList({
  branches,
  branchSubscriptions,
  plans,
  orgPlanId,
  orgPlanLabel,
}: {
  branches: Branch[];
  branchSubscriptions: BranchSubscription[];
  plans: Plan[];
  orgPlanId: string;
  orgPlanLabel: string;
}) {
  const subByBranch = new Map(
    branchSubscriptions.map((bs) => [bs.branch_id, bs])
  );

  return (
    <div className="overflow-x-auto">
    <table className="w-full min-w-[36rem] text-sm">
      <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
        <tr>
          <th className="px-4 py-2 font-medium">Branch</th>
          <th className="px-4 py-2 font-medium">Plan</th>
          <th className="px-4 py-2 font-medium">Source</th>
          <th className="px-4 py-2"></th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {branches.map((b) => (
          <Row
            key={b.id}
            branch={b}
            override={subByBranch.get(b.id) ?? null}
            plans={plans}
            orgPlanId={orgPlanId}
            orgPlanLabel={orgPlanLabel}
          />
        ))}
      </tbody>
    </table>
    </div>
  );
}

function Row({
  branch,
  override,
  plans,
  orgPlanId,
  orgPlanLabel,
}: {
  branch: Branch;
  override: BranchSubscription | null;
  plans: Plan[];
  orgPlanId: string;
  orgPlanLabel: string;
}) {
  const initial = override ? override.plan_id : INHERIT;
  const [selected, setSelected] = useState<string>(initial);
  const [pending, startTransition] = useTransition();

  const onChange = (value: string) => {
    setSelected(value);
    startTransition(async () => {
      if (value === INHERIT) {
        const res = await clearBranchPlanAction(branch.id, null);
        if (!res.ok) {
          toast.error("Couldn't update the branch plan", {
            description: `${branch.name}: ${res.error}`,
          });
        } else {
          toast.success("Branch plan updated", {
            description: `${branch.name} now inherits the org plan.`,
          });
        }
      } else {
        const res = await setBranchPlanAction(branch.id, value, null);
        if (!res.ok) {
          toast.error("Couldn't update the branch plan", {
            description: `${branch.name}: ${res.error}`,
          });
        } else {
          const label = plans.find((p) => p.id === value)?.label ?? "the new plan";
          toast.success("Branch plan updated", {
            description: `${branch.name} is now on ${label}.`,
          });
        }
      }
    });
  };

  const effectivePlanLabel = override
    ? plans.find((p) => p.id === override.plan_id)?.label ?? "(plan)"
    : orgPlanLabel;

  return (
    <tr className="hover:bg-accent/20">
      <td className="px-4 py-2">
        <div className="font-medium">{branch.name}</div>
      </td>
      <td className="px-4 py-2 align-middle">
        <Select value={selected} onValueChange={onChange} disabled={pending}>
          <SelectTrigger className="h-8 w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={INHERIT}>
              Inherit org plan ({orgPlanLabel})
            </SelectItem>
            {plans.map((p) => (
              <SelectItem
                key={p.id}
                value={p.id}
                disabled={p.id === orgPlanId && !override}
              >
                {p.label}
                {p.id === orgPlanId ? " (same as org)" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>
      <td className="px-4 py-2 text-xs text-muted-foreground">
        {override ? "branch override" : "inherited"}
        {override && (
          <div className="text-[11px]">→ {effectivePlanLabel}</div>
        )}
      </td>
      <td className="px-4 py-2 text-right">
        {pending && (
          <Loader2 className="ml-auto h-3 w-3 animate-spin text-muted-foreground" />
        )}
        {!pending && override && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange(INHERIT)}
            title="Clear override and inherit org plan"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </td>
    </tr>
  );
}
