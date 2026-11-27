"use client";

import { useState, useTransition } from "react";
import { Plus, Loader2 } from "lucide-react";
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
import { adminCreatePlanAction } from "@/lib/admin/actions";
import { toast } from "@/lib/toast";

export function CreatePlanDialog() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const onSubmit = (formData: FormData) => {
    const label = String(formData.get("label") ?? "").trim();
    startTransition(async () => {
      const res = await adminCreatePlanAction({
        code: String(formData.get("code") ?? "").trim(),
        label,
        description: (formData.get("description") as string)?.trim() || null,
        monthly_price_cents: parseIntOrNull(formData.get("monthly_price_cents")),
        yearly_price_cents: parseIntOrNull(formData.get("yearly_price_cents")),
        currency: String(formData.get("currency") ?? "GHS").trim() || "GHS",
        is_public: formData.get("is_public") === "on",
        sort_order: Number(formData.get("sort_order") ?? 0) || 0,
      });
      if (!res.ok) {
        toast.error("Couldn't create the plan", { description: res.error });
      } else {
        toast.success("Plan created", { description: label });
        setOpen(false);
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="default">
          <Plus className="mr-1 h-4 w-4" />
          New plan
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create plan</DialogTitle>
          <DialogDescription>
            Plans are presets that bundle capabilities. After creating, edit
            entitlements in the matrix below.
          </DialogDescription>
        </DialogHeader>
        <form action={onSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="code">Code</Label>
              <Input
                id="code"
                name="code"
                placeholder="enterprise_plus"
                required
                pattern="[a-z0-9_-]+"
                title="lowercase letters, digits, _ or -"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="label">Label</Label>
              <Input
                id="label"
                name="label"
                placeholder="Enterprise Plus"
                required
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              name="description"
              placeholder="One-line description shown in the upgrade picker"
              rows={2}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="monthly_price_cents">Monthly (cents)</Label>
              <Input
                id="monthly_price_cents"
                name="monthly_price_cents"
                type="number"
                min={0}
                placeholder="29900"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="yearly_price_cents">Yearly (cents)</Label>
              <Input
                id="yearly_price_cents"
                name="yearly_price_cents"
                type="number"
                min={0}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="currency">Currency</Label>
              <Input
                id="currency"
                name="currency"
                defaultValue="GHS"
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
                defaultValue={50}
              />
            </div>
            <div className="flex items-end gap-2 pb-1">
              <Switch id="is_public" name="is_public" defaultChecked />
              <Label htmlFor="is_public" className="text-sm font-normal">
                Public
              </Label>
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
              Create plan
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function parseIntOrNull(v: FormDataEntryValue | null): number | null {
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}
