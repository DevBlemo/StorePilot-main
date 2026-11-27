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
import { adminTransitionSubscriptionAction } from "@/lib/admin/actions";
import { DestructiveConfirmDialog } from "@/components/admin/destructive-confirm-dialog";
import { toast } from "@/lib/toast";

// "trialing" is intentionally omitted — StorePilot does not offer trials, so
// admins can't move an org into a trial. (The status still exists in the DB
// for legacy orgs; those resolve as Active until their period ends.)
const STATUSES = [
  "active",
  "past_due",
  "paused",
  "canceled",
  "expired",
] as const;

/**
 * Status changes that materially harm customer access. Wrapping these
 * in the typed-confirmation dialog adds a literal "type the org name"
 * gate so an accidental click in the dropdown can't silently kill
 * a paying customer's account.
 *
 * Reversible transitions (active/past_due/paused) go direct —
 * the typed-name tax would be friction for routine ops.
 */
const DESTRUCTIVE_TRANSITIONS = new Set<string>(["canceled", "expired"]);

export function TransitionStatusForm({
  subscriptionId,
  currentStatus,
  orgName,
}: {
  subscriptionId: string;
  currentStatus: string;
  orgName: string;
}) {
  const [status, setStatus] = useState<string>(currentStatus);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const runTransition = (resolvedReason: string | null) => {
    startTransition(async () => {
      const res = await adminTransitionSubscriptionAction(
        subscriptionId,
        status,
        resolvedReason
      );
      if (!res.ok) {
        toast.error("Couldn't change the subscription status", {
          description: res.error,
        });
        return;
      }
      toast.success("Subscription status updated", {
        description: res.message,
      });
      setReason("");
    });
  };

  const onSubmit = () => {
    if (status === currentStatus) {
      toast.error("Pick a different status.");
      return;
    }
    if (DESTRUCTIVE_TRANSITIONS.has(status)) {
      setConfirmOpen(true);
      return;
    }
    runTransition(reason || null);
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label>New status</Label>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
                {s === currentStatus && " · current"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="status_reason">Reason (optional)</Label>
        <Textarea
          id="status_reason"
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      <Button
        onClick={onSubmit}
        disabled={pending || status === currentStatus}
        variant={DESTRUCTIVE_TRANSITIONS.has(status) ? "destructive" : "default"}
      >
        {pending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
        {DESTRUCTIVE_TRANSITIONS.has(status)
          ? `${status === "canceled" ? "Cancel" : "Expire"} subscription`
          : "Transition status"}
      </Button>

      <DestructiveConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`${status === "canceled" ? "Cancel" : "Expire"} ${orgName}'s subscription`}
        description={
          status === "canceled" ? (
            <>
              <p>
                Marks the subscription <strong>canceled</strong>. Entitlements
                stay live until the current period ends, then become expired.
                Billing stops.
              </p>
              <p>
                You can reverse this from the same place before period-end by
                transitioning back to{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono">
                  active
                </code>
                .
              </p>
            </>
          ) : (
            <>
              <p>
                Marks the subscription <strong>expired</strong> immediately.
                All entitlements drop to the capability defaults right now.
                The customer loses access to plan features.
              </p>
              <p>
                Reversible by transitioning back to{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono">
                  active
                </code>
                .
              </p>
            </>
          )
        }
        confirmationText={orgName}
        confirmationLabel="Type the organisation name to confirm"
        confirmLabel={status === "canceled" ? "Cancel subscription" : "Expire subscription"}
        defaultReason={reason}
        successTitle="Subscription status updated"
        errorTitle="Couldn't change the subscription status"
        onConfirm={async ({ reason: dialogReason }) => {
          const res = await adminTransitionSubscriptionAction(
            subscriptionId,
            status,
            dialogReason || null
          );
          if (res.ok) setReason("");
          return res;
        }}
      />
    </div>
  );
}
