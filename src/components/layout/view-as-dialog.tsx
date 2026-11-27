"use client";

import { useState } from "react";
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useAuthStore } from "@/stores/auth-store";
import { useRoles } from "@/hooks/use-roles";

interface ViewAsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Owner/Admin tool to preview the app as a different role. Sets
 * impersonatedRole in the auth store; usePermissions reads it and
 * resolves UI permissions accordingly. Sidebar refilters, page guards
 * recheck, etc.
 *
 * Server-side authorisation is untouched — this is a UI-only preview.
 */
export function ViewAsDialog({ open, onOpenChange }: ViewAsDialogProps) {
  const { data: customRoles } = useRoles();
  const setImpersonatedRole = useAuthStore((s) => s.setImpersonatedRole);
  const [picked, setPicked] = useState<string>("Cashier");

  // Don't offer Owner — that's escalation, not preview. Show only
  // non-built-in custom roles plus the standard descending hierarchy.
  const roleOptions = [
    { value: "Administrator", label: "Administrator" },
    { value: "Manager", label: "Manager" },
    { value: "Cashier", label: "Cashier" },
    { value: "Accountant", label: "Accountant" },
    ...(customRoles
      ?.filter(
        (r) => !r.is_built_in && r.name.toLowerCase() !== "owner"
      )
      .map((r) => ({ value: r.name, label: `${r.name} (custom)` })) ?? []),
  ];

  function activate() {
    setImpersonatedRole(picked);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Eye className="h-4 w-4" /> View as
          </DialogTitle>
          <DialogDescription>
            Preview the app as if you had this role. Your real session is
            unchanged. Exit any time to return to your view.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label>Role</Label>
          <Select value={picked} onValueChange={setPicked}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {roleOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            type="button"
          >
            Cancel
          </Button>
          <Button onClick={activate} type="button">
            Start preview
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
