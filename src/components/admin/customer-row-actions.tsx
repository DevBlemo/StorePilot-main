"use client";

import { useState } from "react";
import { Archive, MoreHorizontal, Pencil, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DestructiveConfirmDialog } from "@/components/admin/destructive-confirm-dialog";
import {
  CustomerFormDialog,
  type CustomerFormSeed,
} from "@/components/admin/customer-form-dialog";
import {
  adminArchiveCustomerAction,
  adminRestoreCustomerAction,
} from "@/lib/admin/customers-actions";
import { toast } from "@/lib/toast";

interface Props {
  customer: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    address: string | null;
    business_name: string | null;
    tax_id: string | null;
    credit_limit: number;
    loyalty_tier: string;
    notes: string | null;
    deleted_at: string | null;
  };
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
}

export function CustomerRowActions({
  customer,
  orgId,
  orgLabel,
  subscriptionId,
}: Props) {
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const archived = customer.deleted_at !== null;

  const seed: CustomerFormSeed = {
    id: customer.id,
    name: customer.name,
    email: customer.email ?? "",
    phone: customer.phone ?? "",
    address: customer.address ?? "",
    business_name: customer.business_name ?? "",
    tax_id: customer.tax_id ?? "",
    credit_limit: String(customer.credit_limit ?? 0),
    loyalty_tier: customer.loyalty_tier ?? "bronze",
    notes: customer.notes ?? "",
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
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem
            disabled={archived}
            onSelect={() => setEditOpen(true)}
          >
            <Pencil className="mr-2 h-3.5 w-3.5" />
            Edit
          </DropdownMenuItem>
          {archived ? (
            <DropdownMenuItem
              onSelect={async () => {
                const res = await adminRestoreCustomerAction(
                  customer.id,
                  orgId,
                  subscriptionId
                );
                if (!res.ok) {
                  toast.error("Couldn't restore the customer", { description: res.error });
                  return;
                }
                toast.success("Customer restored", { description: customer.name });
              }}
            >
              <RotateCcw className="mr-2 h-3.5 w-3.5" />
              Restore
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => setArchiveOpen(true)}
            >
              <Archive className="mr-2 h-3.5 w-3.5" />
              Archive
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <CustomerFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        mode="edit"
        orgId={orgId}
        orgLabel={orgLabel}
        subscriptionId={subscriptionId}
        seed={seed}
      />

      <DestructiveConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Archive ${customer.name}`}
        description={
          <>
            <p>
              The customer is hidden from the tenant&apos;s normal lists, but
              their order history and loyalty balance stay intact. Restore is
              available from this menu.
            </p>
            <p>
              The tenant sees this in their audit log with your reason.
            </p>
          </>
        }
        confirmationText={customer.name}
        confirmationLabel="Type the customer name to confirm"
        confirmLabel="Archive"
        successTitle="Customer archived"
        errorTitle="Couldn't archive the customer"
        onConfirm={async ({ reason }) => {
          const res = await adminArchiveCustomerAction(
            customer.id,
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
