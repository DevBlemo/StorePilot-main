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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { adminCreateCapabilityAction } from "@/lib/admin/actions";
import { toast } from "@/lib/toast";
import type { CapabilityType, QuotaPeriod } from "@/types/database";

export function CreateCapabilityDialog() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [type, setType] = useState<CapabilityType>("boolean");

  const onSubmit = (formData: FormData) => {
    const submittedType = String(formData.get("type") ?? "boolean") as CapabilityType;
    const key = String(formData.get("key") ?? "").trim();
    startTransition(async () => {
      const res = await adminCreateCapabilityAction({
        key,
        label: String(formData.get("label") ?? "").trim(),
        description: (formData.get("description") as string)?.trim() || null,
        type: submittedType,
        category: (formData.get("category") as string)?.trim() || null,
        default_value:
          String(formData.get("default_value") ?? "").trim() ||
          (submittedType === "boolean"
            ? "false"
            : submittedType === "quota"
              ? "0"
              : '"none"'),
        quota_period:
          submittedType === "quota"
            ? ((formData.get("quota_period") as QuotaPeriod) ?? "lifetime")
            : null,
        quota_unit:
          submittedType === "quota"
            ? (formData.get("quota_unit") as string)?.trim() || null
            : null,
        scope: (formData.get("scope") as "org" | "branch") ?? "org",
      });
      if (!res.ok) {
        toast.error("Couldn't create the capability", {
          description: res.error,
        });
      } else {
        toast.success("Capability created", { description: key });
        setOpen(false);
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="default">
          <Plus className="mr-1 h-4 w-4" />
          New capability
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create capability</DialogTitle>
          <DialogDescription>
            Add an atomic capability. Once created, assign it to plans on the
            Plans page or grant it to specific orgs/branches via Overrides.
          </DialogDescription>
        </DialogHeader>
        <form action={onSubmit} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="key">Key</Label>
            <Input
              id="key"
              name="key"
              placeholder="invoicing.export_pdf"
              pattern="[a-z0-9._-]+"
              required
              spellCheck={false}
              className="font-mono"
            />
            <p className="text-[11px] text-muted-foreground">
              Stable identifier used in code. Treat as an API contract.
            </p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="label">Label</Label>
            <Input
              id="label"
              name="label"
              placeholder="PDF invoice export"
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              name="description"
              rows={2}
              placeholder="What this capability unlocks for the customer"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="type">Type</Label>
              <Select
                name="type"
                value={type}
                onValueChange={(v) => setType(v as CapabilityType)}
              >
                <SelectTrigger id="type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="boolean">boolean</SelectItem>
                  <SelectItem value="quota">quota</SelectItem>
                  <SelectItem value="enum">enum</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="scope">Scope</Label>
              <Select name="scope" defaultValue="org">
                <SelectTrigger id="scope">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="org">org</SelectItem>
                  <SelectItem value="branch">branch</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="category">Category</Label>
              <Input
                id="category"
                name="category"
                placeholder="invoicing"
                defaultValue="general"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="default_value">Default (JSON)</Label>
              <Input
                id="default_value"
                name="default_value"
                defaultValue={
                  type === "boolean"
                    ? "false"
                    : type === "quota"
                      ? "0"
                      : '"none"'
                }
                spellCheck={false}
                className="font-mono"
              />
            </div>
          </div>
          {type === "quota" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="quota_period">Quota period</Label>
                <Select name="quota_period" defaultValue="lifetime">
                  <SelectTrigger id="quota_period">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lifetime">lifetime</SelectItem>
                    <SelectItem value="monthly">monthly</SelectItem>
                    <SelectItem value="daily">daily</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="quota_unit">Unit</Label>
                <Input
                  id="quota_unit"
                  name="quota_unit"
                  placeholder="invoices"
                />
              </div>
            </div>
          )}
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
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
