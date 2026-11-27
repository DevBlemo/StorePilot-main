"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { adminSetOrgPlanAction } from "@/lib/admin/actions";
import { toast } from "@/lib/toast";
import type { Plan } from "@/types/database";

/**
 * Plan picker for an organisation.
 *
 * Keyed on the *org*, not its subscription, because the RPC behind
 * `adminSetOrgPlanAction` upserts: it creates a subscription when the org
 * has none and updates it when it does. That is what lets this same form
 * serve both the subscription detail page and the assign-a-plan gateway at
 * /admin/organisations/[id]. Pass `currentPlanId: null` for an org with no
 * subscription yet.
 */
export function ChangePlanForm({
  orgId,
  currentPlanId,
  plans,
}: {
  orgId: string;
  currentPlanId: string | null;
  plans: Plan[];
}) {
  const isAssigning = currentPlanId === null;
  const [planId, setPlanId] = useState(currentPlanId ?? "");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  const onSubmit = () => {
    if (!planId) {
      toast.error("Pick a plan.");
      return;
    }
    if (planId === currentPlanId) {
      toast.error("Pick a different plan.");
      return;
    }
    startTransition(async () => {
      const res = await adminSetOrgPlanAction(orgId, planId, reason || null);
      if (!res.ok) {
        toast.error(
          isAssigning ? "Couldn't assign the plan" : "Couldn't change the plan",
          { description: res.error }
        );
        return;
      }
      toast.success(isAssigning ? "Plan assigned" : "Plan changed", {
        description: res.message,
      });
      setReason("");
    });
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label>{isAssigning ? "Plan" : "New plan"}</Label>
        <Select value={planId} onValueChange={setPlanId}>
          <SelectTrigger>
            <SelectValue placeholder="Select a plan…" />
          </SelectTrigger>
          <SelectContent>
            {plans.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.label}{" "}
                <span className="text-muted-foreground">({p.code})</span>
                {p.id === currentPlanId && " · current"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="reason">Reason (optional)</Label>
        <Textarea
          id="reason"
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why is this changing?"
        />
      </div>
      <Button
        onClick={onSubmit}
        disabled={pending || !planId || planId === currentPlanId}
      >
        {pending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
        {isAssigning ? "Assign plan" : "Apply plan change"}
      </Button>
    </div>
  );
}
