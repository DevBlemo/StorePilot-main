"use client";

import { useActionState, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createBranchAction,
  updateBranchAction,
  type BranchActionResult,
} from "@/lib/branches/actions";
import type { Branch } from "@/types/database";
import { useFormStatus } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { branchKeys } from "@/hooks/use-branches";
import { toast } from "@/lib/toast";

interface BranchFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Provide to edit; omit to create. */
  branch?: Branch | null;
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {label}
    </Button>
  );
}

export function BranchFormDialog({
  open,
  onOpenChange,
  branch,
}: BranchFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open ? (
          <BranchForm
            key={branch?.id ?? "new"}
            branch={branch ?? null}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function BranchForm({
  branch,
  onDone,
}: {
  branch: Branch | null;
  onDone: () => void;
}) {
  const isEditing = !!branch;
  const qc = useQueryClient();

  const action = isEditing ? updateBranchAction : createBranchAction;
  const [state, dispatch] = useActionState<BranchActionResult | null, FormData>(
    action,
    null
  );

  const [name, setName] = useState(branch?.name ?? "");
  const [address, setAddress] = useState(branch?.address ?? "");
  const [phone, setPhone] = useState(branch?.phone ?? "");
  const [email, setEmail] = useState(branch?.email ?? "");

  // Toast the outcome; close + invalidate on success. This effect only fires
  // external work (no setState), so it's allowed under the new react-hooks rule.
  useEffect(() => {
    if (!state) return;
    if (!state.ok) {
      toast.error(
        isEditing ? "Couldn't update the branch" : "Couldn't add the branch",
        { description: state.error }
      );
      return;
    }
    toast.success(isEditing ? "Branch updated" : "Branch added", {
      description: name.trim() || undefined,
    });
    qc.invalidateQueries({ queryKey: branchKeys.all });
    onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEditing ? "Edit Branch" : "Add Branch"}</DialogTitle>
        <DialogDescription>
          {isEditing
            ? "Update contact details for this location."
            : "Create a new location. Staff can be assigned to it afterward."}
        </DialogDescription>
      </DialogHeader>

      <form action={dispatch} className="space-y-4">
        {isEditing && branch && (
          <input type="hidden" name="id" value={branch.id} />
        )}

        <div className="space-y-1.5">
          <Label htmlFor="branch-name">
            Name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="branch-name"
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Osu Branch"
            required
            maxLength={80}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="branch-address">Address</Label>
          <Input
            id="branch-address"
            name="address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Street, city"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="branch-phone">Phone</Label>
            <Input
              id="branch-phone"
              name="phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+233 24 000 0000"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="branch-email">Email</Label>
            <Input
              id="branch-email"
              name="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="branch@business.com"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onDone}
          >
            Cancel
          </Button>
          <SubmitButton label={isEditing ? "Save Changes" : "Create Branch"} />
        </DialogFooter>
      </form>
    </>
  );
}
