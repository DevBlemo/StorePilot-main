"use client";

import { useState, useTransition } from "react";
import { Loader2, Pencil } from "lucide-react";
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
import {
  adminUpdateStaffAction,
  type AdminStaffInput,
} from "@/lib/admin/staff-actions";
import { toast } from "@/lib/toast";

export type StaffFormSeed = {
  id: string;
  first_name: string;
  last_name: string;
  phone: string;
  branch_id: string;
};

export interface StaffBranchOption {
  id: string;
  name: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
  branches: StaffBranchOption[];
  seed: StaffFormSeed;
}

export function StaffEditDialog({
  open,
  onOpenChange,
  orgId,
  orgLabel,
  subscriptionId,
  branches,
  seed,
}: Props) {
  const [form, setForm] = useState<StaffFormSeed>(seed);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm(seed);
      setReason("");
    }
  }

  const update = <K extends keyof StaffFormSeed>(
    key: K,
    value: StaffFormSeed[K]
  ) => setForm((prev) => ({ ...prev, [key]: value }));

  const canSubmit =
    !pending &&
    form.first_name.trim().length > 0 &&
    form.last_name.trim().length > 0 &&
    reason.trim().length >= 5;

  const onSubmit = () => {
    const payload: AdminStaffInput = {
      first_name: form.first_name,
      last_name: form.last_name,
      phone: form.phone || null,
      branch_id: form.branch_id || null,
    };

    startTransition(async () => {
      const res = await adminUpdateStaffAction(
        seed.id,
        orgId,
        subscriptionId,
        payload,
        reason
      );
      if (!res.ok) {
        toast.error("Couldn't save the staff member", {
          description: res.error,
        });
        return;
      }
      toast.success("Staff member updated");
      onOpenChange(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-sm bg-primary/10">
            <Pencil className="h-5 w-5 text-primary" />
          </div>
          <DialogTitle>Edit staff member</DialogTitle>
          <DialogDescription>
            Acting on behalf of <strong>{orgLabel}</strong>. Role changes
            have a separate action.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 py-2 sm:grid-cols-2">
          <Field label="First name" required>
            <Input
              value={form.first_name}
              onChange={(e) => update("first_name", e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="Last name" required>
            <Input
              value={form.last_name}
              onChange={(e) => update("last_name", e.target.value)}
            />
          </Field>

          <Field label="Phone">
            <Input
              value={form.phone}
              onChange={(e) => update("phone", e.target.value)}
            />
          </Field>
          <Field label="Primary branch">
            <select
              value={form.branch_id}
              onChange={(e) => update("branch_id", e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">None</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>

          <div className="sm:col-span-2">
            <Field
              label="Reason (logged for the tenant, at least 5 chars)"
              required
            >
              <Textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Ticket #6231, corrected legal name spelling"
              />
            </Field>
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
            Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-muted-foreground">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
      {children}
    </div>
  );
}
