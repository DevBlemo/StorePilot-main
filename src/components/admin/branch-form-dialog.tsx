"use client";

import { useState, useTransition } from "react";
import { Loader2, MapPin, Pencil } from "lucide-react";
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
  adminCreateBranchAction,
  adminUpdateBranchAction,
  type AdminBranchInput,
} from "@/lib/admin/branches-actions";
import { toast } from "@/lib/toast";

export type BranchFormSeed = {
  id?: string;
  name: string;
  address: string;
  phone: string;
  email: string;
};

const BLANK_SEED: BranchFormSeed = {
  name: "",
  address: "",
  phone: "",
  email: "",
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
  seed?: BranchFormSeed;
}

export function BranchFormDialog({
  open,
  onOpenChange,
  mode,
  orgId,
  orgLabel,
  subscriptionId,
  seed,
}: Props) {
  const [form, setForm] = useState<BranchFormSeed>(
    mode === "edit" && seed ? seed : BLANK_SEED
  );
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm(mode === "edit" && seed ? seed : BLANK_SEED);
      setReason("");
    }
  }

  const update = <K extends keyof BranchFormSeed>(
    key: K,
    value: BranchFormSeed[K]
  ) => setForm((prev) => ({ ...prev, [key]: value }));

  const canSubmit =
    !pending && form.name.trim().length > 0 && reason.trim().length >= 5;

  const onSubmit = () => {
    const payload: AdminBranchInput = {
      name: form.name,
      address: form.address || null,
      phone: form.phone || null,
      email: form.email || null,
    };

    startTransition(async () => {
      const res =
        mode === "create"
          ? await adminCreateBranchAction(orgId, subscriptionId, payload, reason)
          : await adminUpdateBranchAction(
              seed!.id!,
              orgId,
              subscriptionId,
              payload,
              reason
            );

      if (!res.ok) {
        toast.error(
          mode === "create" ? "Couldn't add the branch" : "Couldn't save the branch",
          { description: res.error }
        );
        return;
      }
      toast.success(mode === "create" ? "Branch added" : "Branch saved", {
        description: form.name.trim(),
      });
      onOpenChange(false);
    });
  };

  const isEdit = mode === "edit";

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-sm bg-primary/10">
            {isEdit ? (
              <Pencil className="h-5 w-5 text-primary" />
            ) : (
              <MapPin className="h-5 w-5 text-primary" />
            )}
          </div>
          <DialogTitle>{isEdit ? "Edit branch" : "Add branch"}</DialogTitle>
          <DialogDescription>
            Acting on behalf of <strong>{orgLabel}</strong>. The change is
            recorded in the tenant&apos;s audit log with the reason you provide.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <Field label="Name" required>
            <Input
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="e.g. Adabraka Main"
              autoFocus
            />
          </Field>

          <Field label="Address">
            <Textarea
              rows={2}
              value={form.address}
              onChange={(e) => update("address", e.target.value)}
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Phone">
              <Input
                value={form.phone}
                onChange={(e) => update("phone", e.target.value)}
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => update("email", e.target.value)}
              />
            </Field>
          </div>

          <Field
            label="Reason (logged for the tenant, at least 5 chars)"
            required
          >
            <Textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Ticket #7102, added new branch for Q2 expansion"
            />
          </Field>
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
            {isEdit ? "Save changes" : "Add branch"}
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
