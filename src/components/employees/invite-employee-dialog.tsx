"use client";

import { useState } from "react";
import { Loader2, Monitor, Copy, Check, Mail, Eye, EyeOff, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { inviteEmployee, sendPasswordResetEmail } from "@/lib/employees/actions";
import { useQueryClient } from "@tanstack/react-query";
import { useRoles } from "@/hooks/use-roles";
import { useBranches } from "@/hooks/use-branches";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";
import type { Branch, UserRole } from "@/types/database";

interface InviteEmployeeDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

export function InviteEmployeeDialog({ open, onOpenChange }: InviteEmployeeDialogProps) {
  // Mount the body only while open so all form state resets on close — no
  // useEffect needed to reseed defaults each time the dialog reopens.
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open ? <InviteBody onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function InviteBody({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const { data: customRoles } = useRoles();
  const { data: branches } = useBranches();
  const currentBranch = useAuthStore((s) => s.currentBranch);

  // Default the primary branch to whichever one the admin has scoped to via
  // the header switcher. In "All Branches" mode the primary stays blank so
  // the admin must pick explicitly — otherwise the RPC would silently fall
  // back to the caller's home branch.
  const initialBranchId =
    currentBranch?.id ??
    (branches && branches.length === 1 ? branches[0].id : "");

  // Form state
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<UserRole>("cashier");
  const [pin, setPin] = useState("");
  const [branchId, setBranchId] = useState<string>(initialBranchId);
  // Additional branches the employee can also work at (multi-branch).
  // Primary branch lives in `branchId`; this set is anything beyond that.
  const [additionalBranches, setAdditionalBranches] = useState<Set<string>>(
    new Set()
  );
  const [isPending, setIsPending] = useState(false);

  // Success state — shows credentials
  const [createdEmail, setCreatedEmail] = useState("");
  const [createdPassword, setCreatedPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const isSuccess = !!createdPassword;

  const activeBranches = ((branches as Branch[] | undefined) ?? []).filter(
    (b) => b.is_active || b.id === branchId || additionalBranches.has(b.id)
  );

  // Changing the primary branch atomically prunes it from the "additional"
  // set — both states update in the same event handler, so no effect is
  // needed to keep them consistent.
  function changeBranchId(next: string) {
    setBranchId(next);
    setAdditionalBranches((prev) => {
      if (!prev.has(next)) return prev;
      const updated = new Set(prev);
      updated.delete(next);
      return updated;
    });
  }

  function toggleAdditional(id: string, on: boolean) {
    setAdditionalBranches((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  // Cashiers operate the POS terminal — the PIN is how they punch in/out
  // of a shared device. Other roles don't need it (they work back-office).
  const isCashier = role === "cashier";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!name.trim()) { toast.error("Name is required"); return; }
    if (!email.trim()) { toast.error("Email is required"); return; }
    if (isCashier && !pin) {
      toast.error("Cashiers need a 4-digit POS PIN. They use it to punch in at the till.");
      return;
    }
    if (pin && pin.length !== 4) { toast.error("POS PIN must be exactly 4 digits"); return; }
    if (!branchId) { toast.error("Pick a primary branch for this employee"); return; }

    // First id is the primary (mirrored to profiles.branch_id by the RPC),
    // the rest become additional profile_branches rows.
    const branchIds = [branchId, ...Array.from(additionalBranches)];

    setIsPending(true);
    const result = await inviteEmployee({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim() || undefined,
      role,
      pin: pin || undefined,
      branch_ids: branchIds,
    });
    setIsPending(false);

    if (!result.ok) {
      toast.error("Couldn't add the employee", { description: result.error });
      return;
    }

    // The credentials stay on screen below (they need to be read and copied);
    // the toast just confirms the outcome.
    toast.success("Employee added", { description: result.email });

    // Show credentials
    setCreatedEmail(result.email);
    setCreatedPassword(result.tempPassword);
    queryClient.invalidateQueries({ queryKey: ["staff"] });
  }

  async function handleSendResetEmail() {
    setSendingReset(true);
    const result = await sendPasswordResetEmail(createdEmail);
    setSendingReset(false);
    if (!result.ok) {
      toast.error("Couldn't send the set-password email", {
        description: result.error,
      });
      return;
    }
    setResetSent(true);
    toast.success("Set-password email sent", { description: createdEmail });
  }

  function handleCopyCredentials() {
    const text = `Email: ${createdEmail}\nTemporary Password: ${createdPassword}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isSuccess ? "Employee Created" : "Add Employee"}</DialogTitle>
        {!isSuccess && (
          <DialogDescription>Add a new team member to your business</DialogDescription>
        )}
      </DialogHeader>

      {isSuccess ? (
        /* ─── Success: Show Credentials ─── */
        <div className="space-y-5">
          <div className="rounded-lg bg-success-subtle border border-success/30 p-4 text-center">
            <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-sm bg-card">
              <Check className="h-5 w-5 text-success" />
            </div>
            <p className="font-semibold text-foreground">Employee added</p>
            <p className="text-xs text-success mt-1">Share the login credentials below</p>
          </div>

          {/* Credentials display */}
          <div className="rounded-lg border bg-muted/30 p-4 space-y-3">
            <div>
              <p className="text-xs text-muted-foreground mb-1">Email</p>
              <p className="break-all text-sm font-mono font-medium">{createdEmail}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Temporary Password</p>
              <div className="flex items-center gap-2">
                <p className="min-w-0 break-all text-sm font-mono font-medium flex-1">
                  {showPassword ? createdPassword : "••••••••••••"}
                </p>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10 shrink-0 sm:h-7 sm:w-7"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="space-y-2">
            <Button
              variant="outline"
              className="w-full"
              onClick={handleCopyCredentials}
            >
              {copied ? (
                <><Check className="mr-2 h-4 w-4 text-success" /> Copied</>
              ) : (
                <><Copy className="mr-2 h-4 w-4" /> Copy Credentials</>
              )}
            </Button>

            <Button
              variant="outline"
              className="w-full"
              onClick={handleSendResetEmail}
              disabled={sendingReset || resetSent}
            >
              {sendingReset ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending...</>
              ) : resetSent ? (
                <><Check className="mr-2 h-4 w-4 text-success" /> Reset email sent</>
              ) : (
                <><Mail className="mr-2 h-4 w-4" /> Send &quot;Set Password&quot; Email Instead</>
              )}
            </Button>
          </div>

          <p className="text-xs text-muted-foreground text-center">
            The employee can use these credentials to log in, or use
            &quot;Forgot password?&quot; on the login page to set their own.
          </p>

          <Button className="w-full" onClick={onDone}>
            Done
          </Button>
        </div>
      ) : (
        /* ─── Form ─── */
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Full Name <span className="text-destructive">*</span></Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Big Blemo" required disabled={isPending} />
          </div>

          <div className="space-y-1.5">
            <Label>Email <span className="text-destructive">*</span></Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="blemobusiness.com" required disabled={isPending} />
          </div>

          <div className="space-y-1.5">
            <Label>Phone</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0XX XXX XXXX" disabled={isPending} />
          </div>

          <div className="space-y-1.5">
            <Label>Role <span className="text-destructive">*</span></Label>
            <Select value={role} onValueChange={(v) => setRole(v as UserRole)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="admin">Administrator</SelectItem>
                <SelectItem value="manager">Manager</SelectItem>
                <SelectItem value="cashier">Cashier</SelectItem>
                <SelectItem value="accountant">Accountant</SelectItem>
                {customRoles
                  ?.filter((r) => !r.is_built_in)
                  .map((r) => (
                    <SelectItem key={r.id} value={r.name.toLowerCase()}>
                      {r.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          {/* Primary branch — required. Used as profiles.branch_id and
              marked is_primary=true in profile_branches. Defaults to
              whichever branch the admin has scoped to via the header. */}
          <div className="space-y-1.5">
            <Label>Primary Branch <span className="text-destructive">*</span></Label>
            <Select value={branchId} onValueChange={changeBranchId}>
              <SelectTrigger>
                <SelectValue placeholder="Pick a branch" />
              </SelectTrigger>
              <SelectContent>
                {activeBranches.length === 0 ? (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    No branches available
                  </div>
                ) : (
                  activeBranches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      <div className="flex items-center gap-2">
                        <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>{b.name}</span>
                      </div>
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            {currentBranch && currentBranch.id === branchId && (
              <p className="text-xs text-muted-foreground">
                Pre-filled from your current view. Change if this employee&apos;s home is elsewhere.
              </p>
            )}
          </div>

          {/* Additional branches — optional. Multi-checkbox excluding the
              primary. Skip the block entirely for single-branch orgs. */}
          {activeBranches.filter((b) => b.id !== branchId).length > 0 && (
            <div className="space-y-1.5">
              <Label>Also assigned to <span className="text-xs text-muted-foreground font-normal">(optional)</span></Label>
              <div className="space-y-1.5 rounded-md border p-2.5">
                {activeBranches
                  .filter((b) => b.id !== branchId)
                  .map((b) => {
                    const checked = additionalBranches.has(b.id);
                    return (
                      <label
                        key={b.id}
                        className="flex items-center gap-2 cursor-pointer text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => toggleAdditional(b.id, e.target.checked)}
                          disabled={isPending}
                          className="h-4 w-4 rounded border-input accent-primary cursor-pointer"
                        />
                        <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>{b.name}</span>
                      </label>
                    );
                  })}
              </div>
              <p className="text-xs text-muted-foreground">
                Tick every branch this employee should be able to work at.
                They&apos;ll appear in the staff list at each one.
              </p>
            </div>
          )}

          {/* POS PIN — required for Cashiers (it's how they punch in at the
              till on a shared device). Optional for back-office roles
              (Admin / Manager / Accountant) who never operate the POS.
              Web/back-office access for every role is always email + password. */}
          <div
            className={`space-y-3 rounded-lg border p-3 ${
              isCashier ? "border-primary/40 bg-accent" : ""
            }`}
          >
            <div className="flex items-start gap-3">
              <Monitor className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-medium">
                  POS PIN{" "}
                  {isCashier ? (
                    <span className="text-destructive">*</span>
                  ) : (
                    <span className="text-xs text-muted-foreground font-normal">
                      (optional)
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {isCashier
                    ? "Cashiers use this 4-digit code to punch in at the POS terminal. Without it they can't operate a till. Web back-office login always uses email + password."
                    : "A 4-digit code for fast cashier switching at the POS terminal. Web back-office login always uses email + password. Not needed for back-office-only roles."}
                </p>
              </div>
            </div>
            <div className="ml-7">
              <Input
                type="text"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                placeholder="0000"
                disabled={isPending}
                required={isCashier}
                className="text-center text-lg tracking-[0.5em] font-mono w-32 h-10"
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone} disabled={isPending}>Cancel</Button>
            <Button type="submit" disabled={isPending}>
              {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Add Employee
            </Button>
          </DialogFooter>
        </form>
      )}
    </>
  );
}
