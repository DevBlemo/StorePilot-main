"use client";

import { useState, useTransition } from "react";
import { Loader2, UserPlus, Pencil } from "lucide-react";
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
  adminCreateCustomerAction,
  adminUpdateCustomerAction,
  type AdminCustomerInput,
} from "@/lib/admin/customers-actions";
import { toast } from "@/lib/toast";

export type CustomerFormSeed = {
  id?: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  business_name: string;
  tax_id: string;
  credit_limit: string;
  loyalty_tier: string;
  notes: string;
};

const BLANK_SEED: CustomerFormSeed = {
  name: "",
  email: "",
  phone: "",
  address: "",
  business_name: "",
  tax_id: "",
  credit_limit: "0",
  loyalty_tier: "bronze",
  notes: "",
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "create" → no id, blank form. "edit" → seed.id required. */
  mode: "create" | "edit";
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
  /** Pre-fill for edit; ignored on create (replaced with BLANK_SEED). */
  seed?: CustomerFormSeed;
}

export function CustomerFormDialog({
  open,
  onOpenChange,
  mode,
  orgId,
  orgLabel,
  subscriptionId,
  seed,
}: Props) {
  const [form, setForm] = useState<CustomerFormSeed>(
    mode === "edit" && seed ? seed : BLANK_SEED
  );
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  // Reset on the open-edge instead of via useEffect. Recommended React
  // pattern for "reset child state when a prop changes" — see
  // https://react.dev/learn/you-might-not-need-an-effect#resetting-all-state-when-a-prop-changes
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm(mode === "edit" && seed ? seed : BLANK_SEED);
      setReason("");
    }
  }

  const update = <K extends keyof CustomerFormSeed>(
    key: K,
    value: CustomerFormSeed[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const canSubmit =
    !pending && form.name.trim().length > 0 && reason.trim().length >= 5;

  const onSubmit = () => {
    const payload: AdminCustomerInput = {
      name: form.name,
      email: form.email,
      phone: form.phone,
      address: form.address,
      business_name: form.business_name,
      tax_id: form.tax_id,
      credit_limit: Number(form.credit_limit || 0),
      loyalty_tier: form.loyalty_tier || "bronze",
      notes: form.notes,
    };

    startTransition(async () => {
      const res =
        mode === "create"
          ? await adminCreateCustomerAction(
              orgId,
              subscriptionId,
              payload,
              reason
            )
          : await adminUpdateCustomerAction(
              seed!.id!,
              orgId,
              subscriptionId,
              payload,
              reason
            );

      if (!res.ok) {
        toast.error(
          mode === "create"
            ? "Couldn't add the customer"
            : "Couldn't save the customer",
          { description: res.error }
        );
        return;
      }
      toast.success(mode === "create" ? "Customer added" : "Customer saved", {
        description: form.name.trim(),
      });
      onOpenChange(false);
    });
  };

  const isEdit = mode === "edit";

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-sm bg-primary/10">
            {isEdit ? (
              <Pencil className="h-5 w-5 text-primary" />
            ) : (
              <UserPlus className="h-5 w-5 text-primary" />
            )}
          </div>
          <DialogTitle>
            {isEdit ? "Edit customer" : "Add customer"}
          </DialogTitle>
          <DialogDescription>
            Acting on behalf of <strong>{orgLabel}</strong>. The change is
            recorded in the tenant&apos;s audit log with the reason you provide.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 py-2 sm:grid-cols-2">
          <Field label="Name" required>
            <Input
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="e.g. Akua Mensah"
              autoFocus
            />
          </Field>
          <Field label="Business name">
            <Input
              value={form.business_name}
              onChange={(e) => update("business_name", e.target.value)}
              placeholder="Optional"
            />
          </Field>

          <Field label="Email">
            <Input
              type="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              placeholder="customer@example.com"
            />
          </Field>
          <Field label="Phone">
            <Input
              value={form.phone}
              onChange={(e) => update("phone", e.target.value)}
              placeholder="+233…"
            />
          </Field>

          <Field label="Tax ID">
            <Input
              value={form.tax_id}
              onChange={(e) => update("tax_id", e.target.value)}
            />
          </Field>
          <Field label="Loyalty tier">
            <Input
              value={form.loyalty_tier}
              onChange={(e) => update("loyalty_tier", e.target.value)}
              placeholder="bronze | silver | gold"
            />
          </Field>

          <Field label="Credit limit">
            <Input
              type="number"
              step="0.01"
              min="0"
              value={form.credit_limit}
              onChange={(e) => update("credit_limit", e.target.value)}
            />
          </Field>

          <div className="sm:col-span-2">
            <Field label="Address">
              <Textarea
                rows={2}
                value={form.address}
                onChange={(e) => update("address", e.target.value)}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Internal notes">
              <Textarea
                rows={2}
                value={form.notes}
                onChange={(e) => update("notes", e.target.value)}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field
              label="Reason (logged for the tenant, at least 5 chars)"
              required
            >
              <Textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Ticket #4821, customer requested phone number correction"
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
            {isEdit ? "Save changes" : "Add customer"}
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
