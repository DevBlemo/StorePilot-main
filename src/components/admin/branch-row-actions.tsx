"use client";

import { useState } from "react";
import {
  Activity,
  CreditCard,
  KeyRound,
  MoreHorizontal,
  Pencil,
  PowerOff,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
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
  BranchFormDialog,
  type BranchFormSeed,
} from "@/components/admin/branch-form-dialog";
import {
  adminDeactivateBranchAction,
  adminReactivateBranchAction,
} from "@/lib/admin/branches-actions";
import { toast } from "@/lib/toast";
import { adminPath } from "@/lib/admin/paths";

interface Props {
  branch: {
    id: string;
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    is_active: boolean;
  };
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
}

export function BranchRowActions({
  branch,
  orgId,
  orgLabel,
  subscriptionId,
}: Props) {
  const [editOpen, setEditOpen] = useState(false);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const inactive = !branch.is_active;

  const seed: BranchFormSeed = {
    id: branch.id,
    name: branch.name,
    address: branch.address ?? "",
    phone: branch.phone ?? "",
    email: branch.email ?? "",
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
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem
            disabled={inactive}
            onSelect={() => setEditOpen(true)}
          >
            <Pencil className="mr-2 h-3.5 w-3.5" />
            Edit details
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          {/* Billing + permissions live on their existing admin surfaces.
              Links keep this page authoritative for "where do I manage this?". */}
          <DropdownMenuItem asChild>
            <Link href={adminPath(`/subscriptions/${subscriptionId}#branch-billing`)}>
              <CreditCard className="mr-2 h-3.5 w-3.5" />
              Manage billing plan
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={adminPath(`/overrides?branch=${branch.id}`)}>
              <KeyRound className="mr-2 h-3.5 w-3.5" />
              Manage permissions
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={adminPath(`/audit?branch=${branch.id}`)}>
              <Activity className="mr-2 h-3.5 w-3.5" />
              View activity
            </Link>
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          {inactive ? (
            <DropdownMenuItem
              onSelect={async () => {
                const res = await adminReactivateBranchAction(
                  branch.id,
                  orgId,
                  subscriptionId
                );
                if (!res.ok) {
                  toast.error("Couldn't reactivate the branch", { description: res.error });
                  return;
                }
                toast.success("Branch reactivated", { description: branch.name });
              }}
            >
              <RotateCcw className="mr-2 h-3.5 w-3.5" />
              Reactivate
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => setDeactivateOpen(true)}
            >
              <PowerOff className="mr-2 h-3.5 w-3.5" />
              Deactivate
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <BranchFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        mode="edit"
        orgId={orgId}
        orgLabel={orgLabel}
        subscriptionId={subscriptionId}
        seed={seed}
      />

      <DestructiveConfirmDialog
        open={deactivateOpen}
        onOpenChange={setDeactivateOpen}
        title={`Deactivate ${branch.name}`}
        description={
          <>
            <p>
              Deactivating hides the branch from the POS, prevents new orders
              there, and pauses scheduling. Existing orders, inventory, and
              staff assignments stay intact. The org must keep at least one
              active branch, or deactivation will be refused.
            </p>
            <p>The tenant sees this in their audit log with your reason.</p>
          </>
        }
        confirmationText={branch.name}
        confirmationLabel="Type the branch name to confirm"
        confirmLabel="Deactivate"
        successTitle="Branch deactivated"
        errorTitle="Couldn't deactivate the branch"
        onConfirm={async ({ reason }) => {
          const res = await adminDeactivateBranchAction(
            branch.id,
            orgId,
            subscriptionId,
            reason
          );
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }}
      />
    </>
  );
}
