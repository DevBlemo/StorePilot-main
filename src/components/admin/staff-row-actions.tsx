"use client";

import { useState, useTransition } from "react";
import {
  KeyRound,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DestructiveConfirmDialog } from "@/components/admin/destructive-confirm-dialog";
import {
  StaffEditDialog,
  type StaffBranchOption,
  type StaffFormSeed,
} from "@/components/admin/staff-edit-dialog";
import { StaffRoleDialog } from "@/components/admin/staff-role-dialog";
import {
  adminReactivateStaffAction,
  adminSendStaffPasswordResetAction,
  adminSuspendStaffAction,
} from "@/lib/admin/staff-actions";
import { toast } from "@/lib/toast";

interface Props {
  staff: {
    id: string;
    first_name: string;
    last_name: string;
    email: string;
    phone: string | null;
    role: string;
    branch_id: string | null;
    is_active: boolean;
  };
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
  branches: StaffBranchOption[];
}

export function StaffRowActions({
  staff,
  orgId,
  orgLabel,
  subscriptionId,
  branches,
}: Props) {
  const [editOpen, setEditOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [pendingReset, startResetTransition] = useTransition();

  const isOwner = staff.role.toLowerCase() === "owner";
  const suspended = !staff.is_active;
  const fullName = `${staff.first_name} ${staff.last_name}`.trim();

  const seed: StaffFormSeed = {
    id: staff.id,
    first_name: staff.first_name,
    last_name: staff.last_name,
    phone: staff.phone ?? "",
    branch_id: staff.branch_id ?? "",
  };

  const handlePasswordReset = () => {
    const reason = window.prompt(
      `Send password-reset email to ${staff.email}? Enter a reason (logged for the tenant, min 5 chars):`
    );
    if (!reason || reason.trim().length < 5) return;

    startResetTransition(async () => {
      const res = await adminSendStaffPasswordResetAction(
        staff.id,
        staff.email,
        orgId,
        subscriptionId,
        reason
      );
      if (!res.ok) {
        toast.error("Couldn't send the password reset", {
          description: res.error,
        });
        return;
      }
      toast.success("Password reset sent", { description: staff.email });
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-9 w-9 sm:h-7 sm:w-7">
            <MoreHorizontal className="h-4 w-4" />
            <span className="sr-only">Open actions</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem
            disabled={suspended}
            onSelect={() => setEditOpen(true)}
          >
            <Pencil className="mr-2 h-3.5 w-3.5" />
            Edit details
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={suspended || isOwner}
            onSelect={() => setRoleOpen(true)}
          >
            <ShieldCheck className="mr-2 h-3.5 w-3.5" />
            Change role
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={pendingReset}
            onSelect={(e) => {
              e.preventDefault();
              handlePasswordReset();
            }}
          >
            <KeyRound className="mr-2 h-3.5 w-3.5" />
            Send password reset
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {suspended ? (
            <DropdownMenuItem
              onSelect={async () => {
                const res = await adminReactivateStaffAction(
                  staff.id,
                  orgId,
                  subscriptionId
                );
                if (!res.ok) {
                  toast.error("Couldn't reactivate the staff member", {
                    description: res.error,
                  });
                  return;
                }
                toast.success("Staff member reactivated", {
                  description: fullName,
                });
              }}
            >
              <UserPlus className="mr-2 h-3.5 w-3.5" />
              Reactivate
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              disabled={isOwner}
              onSelect={() => setSuspendOpen(true)}
            >
              <UserMinus className="mr-2 h-3.5 w-3.5" />
              Suspend
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <StaffEditDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        orgId={orgId}
        orgLabel={orgLabel}
        subscriptionId={subscriptionId}
        branches={branches}
        seed={seed}
      />

      <StaffRoleDialog
        open={roleOpen}
        onOpenChange={setRoleOpen}
        userId={staff.id}
        staffLabel={fullName}
        currentRole={staff.role}
        orgId={orgId}
        subscriptionId={subscriptionId}
      />

      <DestructiveConfirmDialog
        open={suspendOpen}
        onOpenChange={setSuspendOpen}
        title={`Suspend ${fullName}`}
        description={
          <>
            <p>
              Suspending sets the profile inactive. The user can no longer
              sign in or use the POS until reactivated. Their order history
              and audit trail stay intact.
            </p>
            <p>The tenant sees this in their audit log with your reason.</p>
          </>
        }
        confirmationText={staff.email}
        confirmationLabel="Type the user's email to confirm"
        confirmLabel="Suspend"
        successTitle="Staff member suspended"
        errorTitle="Couldn't suspend the staff member"
        onConfirm={async ({ reason }) => {
          const res = await adminSuspendStaffAction(
            staff.id,
            orgId,
            subscriptionId,
            reason
          );
          if (!res.ok) return { ok: false, error: res.error };
          return { ok: true, message: fullName };
        }}
      />
    </>
  );
}
