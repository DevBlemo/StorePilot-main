"use client";

import { useState, useTransition } from "react";
import {
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  UserCheck,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { startImpersonationAction } from "@/lib/admin/impersonation-actions";
import {
  IMPERSONATION_DEFAULT_MINUTES,
  IMPERSONATION_MIN_MINUTES,
  IMPERSONATION_MAX_MINUTES,
} from "@/lib/admin/session-constants";
import { toast } from "@/lib/toast";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetUserId: string;
  targetUserLabel: string;
}

type Stage =
  | { kind: "form" }
  | {
      kind: "link";
      magicLinkUrl: string;
      expiresAt: string;
    };

export function ImpersonateUserDialog({
  open,
  onOpenChange,
  targetUserId,
  targetUserLabel,
}: Props) {
  const [stage, setStage] = useState<Stage>({ kind: "form" });
  const [reason, setReason] = useState("");
  const [duration, setDuration] = useState<number>(IMPERSONATION_DEFAULT_MINUTES);
  const [pending, startTransition] = useTransition();

  const reset = () => {
    setStage({ kind: "form" });
    setReason("");
    setDuration(IMPERSONATION_DEFAULT_MINUTES);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const onSubmit = () => {
    startTransition(async () => {
      const res = await startImpersonationAction(
        targetUserId,
        reason,
        duration
      );
      if (!res.ok) {
        toast.error("Couldn't start the impersonation", {
          description: res.error,
        });
        return;
      }
      if (res.data) {
        setStage({
          kind: "link",
          magicLinkUrl: res.data.magicLinkUrl,
          expiresAt: res.data.expiresAt,
        });
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        {stage.kind === "form" ? (
          <FormStage
            targetLabel={targetUserLabel}
            reason={reason}
            setReason={setReason}
            duration={duration}
            setDuration={setDuration}
            pending={pending}
            onCancel={() => handleOpenChange(false)}
            onSubmit={onSubmit}
          />
        ) : (
          <LinkStage
            targetLabel={targetUserLabel}
            magicLinkUrl={stage.magicLinkUrl}
            expiresAt={stage.expiresAt}
            onDone={() => handleOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function FormStage({
  targetLabel,
  reason,
  setReason,
  duration,
  setDuration,
  pending,
  onCancel,
  onSubmit,
}: {
  targetLabel: string;
  reason: string;
  setReason: (v: string) => void;
  duration: number;
  setDuration: (v: number) => void;
  pending: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <>
      <DialogHeader>
        <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-sm bg-warning-subtle">
          <UserCheck className="h-5 w-5 text-warning" />
        </div>
        <DialogTitle>Impersonate {targetLabel}</DialogTitle>
        <DialogDescription className="space-y-2">
          <span className="block">
            Generates a one-time magic-link URL you&apos;ll open in a private /
            incognito window. That window will be signed in as the target
            user; your admin session in this browser stays untouched.
          </span>
          <span className="block">
            The customer sees the impersonation in their own audit log with
            your reason. Make it specific.
          </span>
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3 py-2">
        <div className="space-y-1.5">
          <Label htmlFor="imp_reason">
            Reason (visible to the customer, at least 10 chars)
          </Label>
          <Textarea
            id="imp_reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Ticket #2341, reproducing checkout error reported by Acme"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="imp_duration">Window expires after (minutes)</Label>
          <Input
            id="imp_duration"
            type="number"
            min={IMPERSONATION_MIN_MINUTES}
            max={IMPERSONATION_MAX_MINUTES}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
            className="w-32"
          />
          <p className="text-[11px] text-muted-foreground">
            The audit row marks the impersonation closed after this. The
            Supabase session in the incognito window is governed
            separately and may outlive this window. Sign out there when
            you&apos;re done.
          </p>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button
          type="button"
          onClick={onSubmit}
          disabled={pending || reason.trim().length < 10}
        >
          {pending && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
          Generate magic link
        </Button>
      </DialogFooter>
    </>
  );
}

function LinkStage({
  targetLabel,
  magicLinkUrl,
  expiresAt,
  onDone,
}: {
  targetLabel: string;
  magicLinkUrl: string;
  expiresAt: string;
  onDone: () => void;
}) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(magicLinkUrl);
      toast.success("Magic link copied", {
        description: "Paste it into a private / incognito window.",
      });
    } catch {
      toast.error("Couldn't copy the link", {
        description: "Select the URL above and copy it by hand.",
      });
    }
  };

  return (
    <>
      <DialogHeader>
        <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-sm bg-warning-subtle">
          <Lock className="h-5 w-5 text-warning" />
        </div>
        <DialogTitle>Magic link ready</DialogTitle>
        <DialogDescription className="space-y-2">
          <span className="block">
            Open this URL in a <strong>private / incognito window</strong>{" "}
            to view the app as {targetLabel}. Don&apos;t open it in this
            browser. It would replace your admin session.
          </span>
          <span className="block text-xs">
            The link is single-use and expires in about a minute on Supabase&apos;s
            side. The audit window closes at{" "}
            <code className="font-mono text-[11px]">
              {new Date(expiresAt).toLocaleString()}
            </code>
            .
          </span>
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-2 py-2">
        <div className="break-all rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px]">
          {magicLinkUrl}
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={copy}
            className="flex-1"
          >
            <Copy className="mr-2 h-3 w-3" />
            Copy URL
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            asChild
            className="flex-1"
          >
            <a
              href={magicLinkUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              <ExternalLink className="mr-2 h-3 w-3" />
              Open in new tab
            </a>
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          On a separate device or hostname, &quot;Open in new tab&quot; is
          safe. On the same hostname, prefer copy → paste into an
          incognito window so your admin session isn&apos;t replaced.
        </p>
      </div>

      <DialogFooter>
        <Button type="button" onClick={onDone}>
          Done
        </Button>
      </DialogFooter>
    </>
  );
}
