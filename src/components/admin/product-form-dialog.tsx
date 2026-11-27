"use client";

import { useMemo, useState, useTransition } from "react";
import { Loader2, Package, Pencil } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import {
  adminCreateProductAction,
  adminUpdateProductAction,
  type AdminProductInput,
} from "@/lib/admin/products-actions";
import { toast } from "@/lib/toast";

export type ProductFormSeed = {
  id?: string;
  branch_id: string;
  category_id: string;
  name: string;
  description: string;
  base_price: string;
  cost_price: string;
  tax_rate: string;
  unit: string;
  track_inventory: boolean;
  track_expiry: boolean;
};

export interface BranchOption {
  id: string;
  name: string;
}

export interface CategoryOption {
  id: string;
  name: string;
  branch_id: string;
}

const blankSeed = (defaultBranchId: string): ProductFormSeed => ({
  branch_id: defaultBranchId,
  category_id: "",
  name: "",
  description: "",
  base_price: "0",
  cost_price: "0",
  tax_rate: "0",
  unit: "each",
  track_inventory: true,
  track_expiry: false,
});

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
  branches: BranchOption[];
  categories: CategoryOption[];
  /** Pre-fill for edit; ignored on create. */
  seed?: ProductFormSeed;
}

export function ProductFormDialog({
  open,
  onOpenChange,
  mode,
  orgId,
  orgLabel,
  subscriptionId,
  branches,
  categories,
  seed,
}: Props) {
  const defaultBranchId = seed?.branch_id ?? branches[0]?.id ?? "";

  const [form, setForm] = useState<ProductFormSeed>(
    mode === "edit" && seed ? seed : blankSeed(defaultBranchId)
  );
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  // Open-edge reset — React-recommended alternative to useEffect.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm(mode === "edit" && seed ? seed : blankSeed(defaultBranchId));
      setReason("");
    }
  }

  const branchCategories = useMemo(
    () => categories.filter((c) => c.branch_id === form.branch_id),
    [categories, form.branch_id]
  );

  const update = <K extends keyof ProductFormSeed>(
    key: K,
    value: ProductFormSeed[K]
  ) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      // Clear category when branch changes — categories are branch-scoped.
      if (key === "branch_id" && prev.branch_id !== value) {
        next.category_id = "";
      }
      return next;
    });
  };

  const canSubmit =
    !pending &&
    form.name.trim().length > 0 &&
    form.branch_id.length > 0 &&
    reason.trim().length >= 5 &&
    Number(form.base_price || 0) >= 0;

  const onSubmit = () => {
    const payload: AdminProductInput = {
      name: form.name,
      description: form.description,
      category_id: form.category_id || null,
      base_price: Number(form.base_price || 0),
      cost_price: Number(form.cost_price || 0),
      tax_rate: Number(form.tax_rate || 0),
      unit: form.unit || "each",
      track_inventory: form.track_inventory,
      track_expiry: form.track_expiry,
    };

    startTransition(async () => {
      const res =
        mode === "create"
          ? await adminCreateProductAction(
              orgId,
              form.branch_id,
              subscriptionId,
              payload,
              reason
            )
          : await adminUpdateProductAction(
              seed!.id!,
              orgId,
              subscriptionId,
              payload,
              reason
            );

      if (!res.ok) {
        toast.error(
          mode === "create"
            ? "Couldn't add the product"
            : "Couldn't save the product",
          { description: res.error }
        );
        return;
      }
      toast.success(mode === "create" ? "Product added" : "Product saved", {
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
              <Package className="h-5 w-5 text-primary" />
            )}
          </div>
          <DialogTitle>
            {isEdit ? "Edit product" : "Add product"}
          </DialogTitle>
          <DialogDescription>
            Acting on behalf of <strong>{orgLabel}</strong>. The change is
            recorded in the tenant&apos;s audit log with the reason you provide.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 py-2 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Name" required>
              <Input
                value={form.name}
                onChange={(e) => update("name", e.target.value)}
                placeholder="e.g. Bottled water 500ml"
                autoFocus
              />
            </Field>
          </div>

          <Field label="Branch" required>
            <select
              value={form.branch_id}
              onChange={(e) => update("branch_id", e.target.value)}
              disabled={isEdit}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
            >
              {branches.length === 0 && <option value="">No branches</option>}
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {isEdit && (
              <p className="text-[11px] text-muted-foreground">
                Branch is immutable. Moving a product across branches has
                inventory implications and needs a dedicated flow.
              </p>
            )}
          </Field>

          <Field label="Category">
            <select
              value={form.category_id}
              onChange={(e) => update("category_id", e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">Uncategorised</option>
              {branchCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Base price" required>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={form.base_price}
              onChange={(e) => update("base_price", e.target.value)}
            />
          </Field>
          <Field label="Cost price">
            <Input
              type="number"
              step="0.01"
              min="0"
              value={form.cost_price}
              onChange={(e) => update("cost_price", e.target.value)}
            />
          </Field>

          <Field label="Tax rate (0 to 1)">
            <Input
              type="number"
              step="0.0001"
              min="0"
              max="1"
              value={form.tax_rate}
              onChange={(e) => update("tax_rate", e.target.value)}
            />
          </Field>
          <Field label="Unit">
            <Input
              value={form.unit}
              onChange={(e) => update("unit", e.target.value)}
              placeholder="each / kg / ml"
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2">
            <ToggleField
              label="Track inventory"
              checked={form.track_inventory}
              onCheckedChange={(v) => update("track_inventory", v)}
            />
            <ToggleField
              label="Track expiry"
              checked={form.track_expiry}
              onCheckedChange={(v) => update("track_expiry", v)}
            />
          </div>

          <div className="sm:col-span-2">
            <Field label="Description">
              <Textarea
                rows={2}
                value={form.description}
                onChange={(e) => update("description", e.target.value)}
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
                placeholder="e.g. Ticket #5102, corrected price after customer report"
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
            {isEdit ? "Save changes" : "Add product"}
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

function ToggleField({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between rounded-md border border-input px-3 py-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </label>
  );
}
