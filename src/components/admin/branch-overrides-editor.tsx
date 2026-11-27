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
  adminSetBranchPlanAction,
  adminClearBranchPlanAction,
} from "@/lib/admin/actions";
import { toast } from "@/lib/toast";
import type { Branch, BranchSubscription, Plan } from "@/types/database";

const INHERIT = "__inherit__";

/**
 * Per-branch plan picker. A row exists in `branch_subscriptions` only when
 * a branch deviates from its org's plan; clearing the override deletes the
 * row and the branch falls back to inheriting the org plan.
 *
 * The `orgId` prop isn't used directly here — the underlying RPC derives
 * org_id from the branch — but the caller passes it for symmetry with
 * other admin components, so we accept and ignore it.
 */
export function BranchOverridesEditor({
  branches,
  branchSubs,
  plans,
  orgPlanId,
}: {
  orgId: string;
  branches: Branch[];
  branchSubs: BranchSubscription[];
  plans: Plan[];
  orgPlanId: string;
}) {
  const subByBranch = new Map(branchSubs.map((bs) => [bs.branch_id, bs]));

  return (
    /* Branch + plan + action controls need more width than a phone has;
       scroll the table rather than the page. */
    <div className="overflow-x-auto">
    <table className="w-full min-w-xl text-sm">
      <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
        <tr>
          <th className="px-4 py-2 font-medium">Branch</th>
          <th className="px-4 py-2 font-medium">Effective plan</th>
          <th className="px-4 py-2 font-medium">Source</th>
          <th className="px-4 py-2"></th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {branches.map((b) => (
          <BranchRow
            key={b.id}
            branch={b}
            override={subByBranch.get(b.id) ?? null}
            plans={plans}
            orgPlanId={orgPlanId}
          />
        ))}
        {branches.length === 0 && (
          <tr>
            <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
              No branches yet.
            </td>
          </tr>
        )}
      </tbody>
    </table>
    </div>
  );
}

function BranchRow({
  branch,
  override,
  plans,
  orgPlanId,
}: {
  branch: Branch;
  override: BranchSubscription | null;
  plans: Plan[];
  orgPlanId: string;
}) {
  const initial = override ? override.plan_id : INHERIT;
  const [selected, setSelected] = useState<string>(initial);
  const [pending, startTransition] = useTransition();

  const effectivePlan =
    plans.find((p) => p.id === (override ? override.plan_id : orgPlanId)) ?? null;

  const onChange = (value: string) => {
    setSelected(value);
    startTransition(async () => {
      if (value === INHERIT) {
        const res = await adminClearBranchPlanAction(branch.id, null);
        if (!res.ok) {
          toast.error("Couldn't clear the branch plan", {
            description: res.error,
          });
          return;
        }
        toast.success("Branch now inherits the org plan", {
          description: branch.name,
        });
      } else {
        const res = await adminSetBranchPlanAction(branch.id, value, null);
        if (!res.ok) {
          toast.error("Couldn't set the branch plan", {
            description: res.error,
          });
          return;
        }
        const label = plans.find((p) => p.id === value)?.label;
        toast.success("Branch plan updated", {
          description: label ? `${branch.name} → ${label}` : branch.name,
        });
      }
    });
  };

  return (
    <tr className="hover:bg-accent/20">
      <td className="px-4 py-2">
        <div className="font-medium">{branch.name}</div>
        <div className="font-mono text-[11px] text-muted-foreground">
          {branch.id.slice(0, 8)}…
        </div>
      </td>
      <td className="px-4 py-2 align-middle">
        <Select value={selected} onValueChange={onChange} disabled={pending}>
          <SelectTrigger className="h-8 w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={INHERIT}>
              Inherit org plan
              {effectivePlan && ` (${effectivePlan.label})`}
            </SelectItem>
            {plans.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>
      <td className="px-4 py-2 text-xs text-muted-foreground">
        {override ? "branch override" : "inherited"}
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
