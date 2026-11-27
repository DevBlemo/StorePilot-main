"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  openSupportSessionAction,
  closeSupportSessionAction,
} from "@/lib/admin/support-sessions-actions";
import {
  SUPPORT_SESSION_DEFAULT_MINUTES,
  SUPPORT_SESSION_MAX_MINUTES,
  SUPPORT_SESSION_MIN_MINUTES,
} from "@/lib/admin/session-constants";
import { toast } from "@/lib/toast";
import type { SupportSession } from "@/types/database";

interface Props {
  orgId: string;
  orgName: string;
  /**
   * The caller's currently-active session, if any. May target this org
   * (we show End-session controls) or a different one (we show a
   * "switch session" affordance).
   */
  activeSession: SupportSession | null;
  /**
   * If true, the page query string carried `?support=required` — i.e.
   * the admin tried to view a session-gated thing without one. We
   * highlight the start-session form.
   */
  requiredHint?: boolean;
}

export function SupportSessionControls({
  orgId,
  orgName,
  activeSession,
  requiredHint = false,
}: Props) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [duration, setDuration] = useState<number>(
    SUPPORT_SESSION_DEFAULT_MINUTES
  );
  const [pending, startTransition] = useTransition();

  const isOwnTarget = activeSession?.target_org_id === orgId;
  const isOtherTarget = activeSession && !isOwnTarget;

  const onStart = () => {
    startTransition(async () => {
      const res = await openSupportSessionAction(orgId, reason, duration);
      if (!res.ok) {
        toast.error("Couldn't start the support session", {
          description: res.error,
        });
        return;
      }
      toast.success("Support session started", {
        description: `Access to ${orgName} for ${duration} minutes.`,
      });
      setReason("");
      router.refresh();
    });
  };

  const onEnd = () => {
    if (!activeSession) return;
    startTransition(async () => {
      const res = await closeSupportSessionAction(activeSession.id);
      if (!res.ok) {
        toast.error("Couldn't end the support session", {
          description: res.error,
        });
        return;
      }
      toast.success("Support session ended");
      router.refresh();
    });
  };

  // STATE: session active for THIS org
  if (isOwnTarget && activeSession) {
    const expires = new Date(activeSession.expires_at);
    return (
      <Card className="border-warning/30 bg-warning-subtle">
        <CardHeader>
          <div className="flex items-center gap-2 text-warning">
            <Eye className="h-5 w-5" />
            <CardTitle className="text-base">
              Support session active
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div>
            You can read this org&apos;s tenant data (staff profiles,
            customers, orders, invoices, payments) until{" "}
            <span className="font-medium tabular-nums">
              {expires.toLocaleString()}
            </span>
            .
          </div>
          <div className="rounded-md border border-warning/30 bg-background/50 p-2 text-xs">
            <div className="text-muted-foreground">Reason logged:</div>
            <div className="mt-0.5">{activeSession.reason}</div>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={onEnd}
            disabled={pending}
          >
            {pending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <EyeOff className="mr-2 h-4 w-4" />
            )}
            End session now
          </Button>
        </CardContent>
      </Card>
    );
  }

  // STATE: session active for a DIFFERENT org. Offer to switch.
  // (Opening here will auto-close the other one server-side.)
  return (
    <Card
      className={
        requiredHint
          ? "border-warning/30 bg-warning-subtle"
          : isOtherTarget
            ? "border-warning/30"
            : ""
      }
    >
      <CardHeader>
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-muted-foreground" />
          <CardTitle className="text-base">
            {requiredHint
              ? "Start a support session"
              : "Read tenant data"}
          </CardTitle>
        </div>
        <p className="text-xs text-muted-foreground">
          {requiredHint
            ? `You tried to view data for ${orgName} without an active support session. Open one to continue.`
            : `By default platform admins can't read this org's staff, customers, orders, or invoices. Open a session for time-boxed access. The customer sees it in their audit log.`}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {isOtherTarget && (
          <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning-subtle p-2 text-xs">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>
              You currently have a session open for a different org.
              Starting a new one will end the old one automatically.
            </span>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="reason">Reason (visible to the customer)</Label>
          <Textarea
            id="reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Ticket #1234, investigating duplicate invoices"
          />
          <p className="text-[11px] text-muted-foreground">
            At least 5 characters. This appears in the customer&apos;s own
            audit trail.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="duration" className="flex items-center gap-1">
            <Clock className="h-3 w-3" /> Duration (minutes)
          </Label>
          <Input
            id="duration"
            type="number"
            min={SUPPORT_SESSION_MIN_MINUTES}
            max={SUPPORT_SESSION_MAX_MINUTES}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
            className="w-32"
          />
          <p className="text-[11px] text-muted-foreground">
            {SUPPORT_SESSION_MIN_MINUTES} to {SUPPORT_SESSION_MAX_MINUTES}{" "}
            minutes. Auto-closes when the timer hits zero.
          </p>
        </div>

        <Button
          type="button"
          onClick={onStart}
          disabled={pending || reason.trim().length < 5}
        >
          {pending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Eye className="mr-2 h-4 w-4" />
          )}
          Start support session
        </Button>
      </CardContent>
    </Card>
  );
}
