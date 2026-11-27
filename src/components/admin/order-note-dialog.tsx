"use client";

import { useState, useTransition } from "react";
import { Loader2, StickyNote } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { adminAddOrderNoteAction } from "@/lib/admin/orders-actions";
import { toast } from "@/lib/toast";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string;
  orderShortId: string;
  orgId: string;
  subscriptionId: string;
}

export function OrderNoteDialog({
  open,
  onOpenChange,
  orderId,
  orderShortId,
  orgId,
  subscriptionId,
}: Props) {
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setNote("");
    }
  }

  const canSubmit = !pending && note.trim().length >= 3;

  const onSubmit = () => {
    startTransition(async () => {
      const res = await adminAddOrderNoteAction(
        orderId,
        orgId,
        subscriptionId,
        note
      );
      if (!res.ok) {
        toast.error("Couldn't add the note", { description: res.error });
        return;
      }
      toast.success("Note added", {
        description: `Order ${orderShortId}…`,
      });
      onOpenChange(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-sm bg-primary/10">
            <StickyNote className="h-5 w-5 text-primary" />
          </div>
          <DialogTitle>Add note to order {orderShortId}…</DialogTitle>
          <DialogDescription>
            The note is recorded in the tenant&apos;s audit log. It does NOT
            modify the order itself.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              Note <span className="ml-0.5 text-destructive">*</span>
            </Label>
            <Textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Customer called: disputed line item 2, awaiting receipt"
              autoFocus
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button type="button" onClick={onSubmit} disabled={!canSubmit}>
            {pending && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
            Add note
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
