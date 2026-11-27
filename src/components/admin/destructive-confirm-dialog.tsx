"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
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
import { toast } from "@/lib/toast";

/**
 * Reusable destructive-action confirmation dialog.
 *
 * Three safety gates before the action fires:
 *   1. Open the dialog (intent)
 *   2. Type the exact target name (literal match)
 *   3. Provide a reason (audit trail)
 *
 * Designed to wrap admin deletes / cancellations / disables — anything
 * that's hard to undo. The dialog's `onConfirm` runs in a transition so
 * the caller can disable surrounding UI while it's in flight.
 *
 * The caller passes the action and returns a `{ ok, error }` shape. The
 * dialog reports the outcome itself with a toast (error: stays open so the
 * admin can retry; success: closes), so callers should NOT toast the result
 * of `onConfirm` themselves — pass `successTitle` / `errorTitle` instead.
 */

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Headline ("Delete acme-corp"). */
  title: string;
  /** Plain-English explanation of what will happen. */
  description: React.ReactNode;
  /** Literal text the user must type. Compared case-sensitive after trim. */
  confirmationText: string;
  /** Label shown above the typed-confirmation input. */
  confirmationLabel?: string;
  /** Action button label, defaults to "Delete". */
  confirmLabel?: string;
  /**
   * Success toast title ("Order voided"). Defaults to the `message` the
   * action returned, else "<confirmLabel> complete". When given, a returned
   * `message` becomes the toast's description.
   */
  successTitle?: string;
  /** Error toast title. Defaults to "Couldn't <confirmLabel>". */
  errorTitle?: string;
  /** Whether the reason field is required (defaults to true). */
  requireReason?: boolean;
  /**
   * Pre-fill the reason field on open. Useful when this dialog is
   * invoked from a form whose own reason field captured a value the
   * user already typed.
   */
  defaultReason?: string;
  /**
   * Called with the typed value + reason after both gates pass. Should
   * return a result; on `ok: false` the dialog stays open and the error
   * is shown as a toast.
   */
  onConfirm: (input: {
    typedConfirmation: string;
    reason: string;
  }) => Promise<{ ok: true; message?: string } | { ok: false; error: string }>;
  /** Optional: called on a successful confirm before dialog closes. */
  onSuccess?: () => void;
}

export function DestructiveConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmationText,
  confirmationLabel = "Type the name to confirm",
  confirmLabel = "Delete",
  successTitle,
  errorTitle,
  requireReason = true,
  defaultReason = "",
  onConfirm,
  onSuccess,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState(defaultReason);
  const [pending, startTransition] = useTransition();

  const typedMatches = typed.trim() === confirmationText.trim();
  const reasonValid = !requireReason || reason.trim().length > 0;
  const canConfirm = typedMatches && reasonValid && !pending;

  const reset = () => {
    setTyped("");
    setReason(defaultReason);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const handleConfirm = () => {
    startTransition(async () => {
      const result = await onConfirm({
        typedConfirmation: typed,
        reason: reason.trim(),
      });
      if (!result.ok) {
        toast.error(errorTitle ?? `Couldn't ${confirmLabel.toLowerCase()}`, {
          description: result.error,
        });
        return;
      }
      toast.success(
        successTitle ?? result.message ?? `${confirmLabel} complete`,
        { description: successTitle ? result.message : undefined }
      );
      onSuccess?.();
      reset();
      onOpenChange(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-sm bg-destructive/10">
            <AlertTriangle className="h-5 w-5 text-destructive" />
          </div>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              {description}
            </div>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="dcd_confirmation" className="text-sm">
              {confirmationLabel}
            </Label>
            <Input
              id="dcd_confirmation"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={confirmationText}
              autoComplete="off"
              spellCheck={false}
              className={
                typed.length > 0 && !typedMatches
                  ? "border-destructive"
                  : undefined
              }
            />
            <p className="text-[11px] text-muted-foreground">
              Required:{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono">
                {confirmationText}
              </code>
            </p>
          </div>

          {requireReason && (
            <div className="space-y-1.5">
              <Label htmlFor="dcd_reason" className="text-sm">
                Reason (will be logged)
              </Label>
              <Textarea
                id="dcd_reason"
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Why are you doing this?"
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => handleOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleConfirm}
            disabled={!canConfirm}
          >
            {pending && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
