"use client";

import { useState } from "react";
import { Check, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  useUpdateStaffRole,
  useUpdateStaffPin,
  useClearStaffPin,
} from "@/hooks/use-staff";
import { useRoles } from "@/hooks/use-roles";
import { useSupabase } from "@/hooks/use-supabase";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import type { Profile } from "@/types/database";

type EmployeeWithBranch = Profile & { branches?: { name: string } | null };

interface EditEmployeeDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  employee: EmployeeWithBranch | null;
}

export function EditEmployeeDialog({ open, onOpenChange, employee }: EditEmployeeDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && employee ? (
          <EmployeeForm
            key={employee.id}
            employee={employee}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EmployeeForm({
  employee,
  onDone,
}: {
  employee: EmployeeWithBranch;
  onDone: () => void;
}) {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const { data: customRoles } = useRoles();
  const updateRole = useUpdateStaffRole();
  const updatePin = useUpdateStaffPin();
  const clearPin = useClearStaffPin();

  const [firstName, setFirstName] = useState(employee.first_name);
  const [lastName, setLastName] = useState(employee.last_name);
  const [phone, setPhone] = useState(employee.phone ?? "");
  const [role, setRole] = useState(employee.role);
  // Always start blank — pin_hash holds bcrypt and can't be reversed.
  // Leaving it empty means "don't change the PIN."
  const [pin, setPin] = useState("");
  const [isPending, setIsPending] = useState(false);

  // Snapshot the original PIN-set state from the row that opened the dialog,
  // so that "PIN currently set" status updates immediately after Clear.
  const hasPinSet = !!employee.pin_hash;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (pin && pin.length !== 4) {
      toast.error("PIN must be exactly 4 digits");
      return;
    }

    setIsPending(true);

    try {
      // 1. Name + phone — direct profile update (RLS scopes to org).
      const { error: profileErr } = await supabase
        .from("profiles")
        .update({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          phone: phone.trim() || null,
        })
        .eq("id", employee.id);
      if (profileErr) throw profileErr;

      // 2. Role — only if it changed AND we're not editing an Owner.
      //    Routes through updateEmployeeRoleAction for friendly errors.
      const roleChanged =
        role.toLowerCase() !== (employee.role ?? "").toLowerCase();
      const isOwnerEdit = employee.role.toLowerCase() === "owner";
      if (roleChanged && !isOwnerEdit) {
        await updateRole.mutateAsync({
          id: employee.id,
          role: role as Profile["role"],
        });
      }

      // 3. PIN — if user typed a new one, hash it via the server action.
      if (pin) {
        await updatePin.mutateAsync({ id: employee.id, pin });
      }

      queryClient.invalidateQueries({ queryKey: ["staff"] });
      queryClient.invalidateQueries({ queryKey: ["employee"] });
      toast.success("Employee updated", {
        description: `${firstName.trim()} ${lastName.trim()}`.trim(),
      });
      onDone();
    } catch (err) {
      toast.error("Couldn't update the employee", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIsPending(false);
    }
  }

  async function handleClearPin() {
    try {
      await clearPin.mutateAsync(employee.id);
      // Re-fetch immediately so hasPinSet reflects reality.
      queryClient.invalidateQueries({ queryKey: ["staff"] });
      queryClient.invalidateQueries({ queryKey: ["employee"] });
      toast.success("PIN cleared");
    } catch (err) {
      toast.error("Couldn't clear the PIN", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit Employee</DialogTitle>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>First Name</Label>
            <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} required disabled={isPending} />
          </div>
          <div className="space-y-1.5">
            <Label>Last Name</Label>
            <Input value={lastName} onChange={(e) => setLastName(e.target.value)} required disabled={isPending} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Phone</Label>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0XX XXX XXXX" disabled={isPending} />
        </div>

        <div className="space-y-1.5">
          <Label>Role</Label>
          {employee.role.toLowerCase() === "owner" ? (
            <div className="flex items-center gap-2 rounded-md border border-input bg-muted/40 px-3 py-2 text-sm">
              <span className="font-medium">Owner</span>
              <span className="text-xs text-muted-foreground">
                (protected role, cannot be changed)
              </span>
            </div>
          ) : (
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="admin">Administrator</SelectItem>
                <SelectItem value="manager">Manager</SelectItem>
                <SelectItem value="cashier">Cashier</SelectItem>
                <SelectItem value="accountant">Accountant</SelectItem>
                {customRoles
                  ?.filter((r) => !r.is_built_in && r.name.toLowerCase() !== "owner")
                  .map((r) => (
                    <SelectItem key={r.id} value={r.name.toLowerCase()}>
                      {r.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {/* PIN section */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label>POS PIN</Label>
            {hasPinSet && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Check className="h-3 w-3 text-primary" /> Currently set
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              placeholder={hasPinSet ? "Type to change" : "0000"}
              className="text-center text-lg tracking-[0.5em] font-mono w-32"
              disabled={isPending}
            />
            {hasPinSet && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearPin}
                disabled={isPending || clearPin.isPending}
              >
                {clearPin.isPending ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="mr-1 h-3.5 w-3.5" />
                )}
                Clear
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {hasPinSet
              ? "PINs are stored hashed; the existing one cannot be shown. Type 4 digits to set a new PIN, or leave empty to keep the current one."
              : "Optional. 4 digits used for fast cashier switching at the POS terminal."}
          </p>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
          <Button type="submit" disabled={isPending}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save Changes
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
