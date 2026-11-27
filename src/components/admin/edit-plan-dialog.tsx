"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { adminUpdatePlanAction } from "@/lib/admin/actions";
import { toast } from "@/lib/toast";
import type { Plan } from "@/types/database";

/**
 * Edit a single plan's details — price, label, visibility. Pricing
 * is entered in major units (e.g. 349 for GH₵ 349) and persisted as cents.
 *
 * Pair with adminUpdatePlanAction; the server action revalidates
 * /admin/plans on success so the card grid reflects the new values.
 */
export function EditPlanDialog({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const onSubmit = (formData: FormData) => {
    startTransition(async () => {
      const label = String(formData.get("label") ?? "").trim();
      if (!label) {
        toast.error("Label is required");
        return;
      }

      const res = await adminUpdatePlanAction(plan.id, {
        label,
        description:
          (formData.get("description") as string)?.trim() || null,
        monthly_price_cents: parseMajorToCents(
          formData.get("monthly_price")
        ),
        yearly_price_cents: parseMajorToCents(formData.get("yearly_price")),
        currency:
          String(formData.get("currency") ?? "").trim().toUpperCase() ||
          plan.currency,
        is_public: formData.get("is_public") === "on",
        is_active: formData.get("is_active") === "on",
        sort_order: Number(formData.get("sort_order") ?? 0) || 0,
      });
      if (!res.ok) {
        toast.error("Couldn't update the plan", { description: res.error });
      } else {
        toast.success("Plan updated", { description: label });
        setOpen(false);
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="mt-3 w-full justify-start"
        >
          Edit details
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit {plan.label}</DialogTitle>
          <DialogDescription>
            Updates apply immediately to every org on this plan. Capability
            entitlements are edited in the matrix below.
          </DialogDescription>
        </DialogHeader>
        <form action={onSubmit} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="label">Label</Label>
            <Input
              id="label"
              name="label"
              defaultValue={plan.label}
              required
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              name="description"
              defaultValue={plan.description ?? ""}
              rows={2}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="monthly_price">Monthly ({plan.currency})</Label>
              <Input
                id="monthly_price"
                name="monthly_price"
                type="number"
                min={0}
                step="0.01"
                defaultValue={centsToMajor(plan.monthly_price_cents)}
                placeholder="349"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="yearly_price">Yearly ({plan.currency})</Label>
              <Input
                id="yearly_price"
                name="yearly_price"
                type="number"
                min={0}
                step="0.01"
                defaultValue={centsToMajor(plan.yearly_price_cents)}
                placeholder="3490"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="currency">Currency</Label>
              <Input
                id="currency"
                name="currency"
                defaultValue={plan.currency}
                maxLength={3}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="sort_order">Sort order</Label>
              <Input
                id="sort_order"
                name="sort_order"
                type="number"
                defaultValue={plan.sort_order}
              />
            </div>
            <div className="flex flex-col gap-2 pt-6">
              <div className="flex items-center gap-2">
                <Switch
                  id="is_public"
                  name="is_public"
                  defaultChecked={plan.is_public}
                />
                <Label htmlFor="is_public" className="text-sm font-normal">
                  Public
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="is_active"
                  name="is_active"
                  defaultChecked={plan.is_active}
                />
                <Label htmlFor="is_active" className="text-sm font-normal">
                  Active
                </Label>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function centsToMajor(cents: number | null): string {
  if (cents == null) return "";
  return (cents / 100).toString();
}

function parseMajorToCents(v: FormDataEntryValue | null): number | null {
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}
