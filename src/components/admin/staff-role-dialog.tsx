"use client";

import { useState, useTransition } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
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
import { adminChangeStaffRoleAction } from "@/lib/admin/staff-actions";
import { toast } from "@/lib/toast";

const ROLE_CHOICES = [
  "admin",
  "manager",
  "cashier",
  "accountant",
  "super_admin",
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  staffLabel: string;
  currentRole: string;
  orgId: string;
  subscriptionId: string;
}

export function StaffRoleDialog({
  open,
  onOpenChange,
  userId,
  staffLabel,
  currentRole,
  orgId,
  subscriptionId,
}: Props) {
  const [role, setRole] = useState(currentRole);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setRole(currentRole);
      setReason("");
    }
  }

  const canSubmit =
    !pending && role !== currentRole && reason.trim().length >= 5;

  const onSubmit = () => {
    startTransition(async () => {
      const res = await adminChangeStaffRoleAction(
        userId,
        orgId,
        subscriptionId,
        role,
        reason
      );
      if (!res.ok) {
        toast.error("Couldn't change the role", { description: res.error });
        return;
      }
      toast.success("Role changed", {
        description: `${staffLabel} is now ${role}.`,
      });
      onOpenChange(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-sm bg-primary/10">
            <ShieldCheck className="h-5 w-5 text-primary" />
          </div>
          <DialogTitle>Change role for {staffLabel}</DialogTitle>
          <DialogDescription>
            Owner cannot be assigned through this path. Use a
            transfer-ownership flow.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              New role
            </Label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              {ROLE_CHOICES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              {!ROLE_CHOICES.includes(currentRole) && (
                <option value={currentRole}>{currentRole} (current)</option>
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              Reason (logged for the tenant, at least 5 chars)
              <span className="ml-0.5 text-destructive">*</span>
            </Label>
            <Textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Ticket #4901, promotion approved by owner"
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
            Change role
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
