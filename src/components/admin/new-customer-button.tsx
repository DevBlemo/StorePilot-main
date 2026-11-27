"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CustomerFormDialog } from "@/components/admin/customer-form-dialog";

interface Props {
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
  disabled?: boolean;
  disabledReason?: string;
}

export function NewCustomerButton({
  orgId,
  orgLabel,
  subscriptionId,
  disabled,
  disabledReason,
}: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        size="sm"
        onClick={() => setOpen(true)}
        disabled={disabled}
        title={disabled ? disabledReason : undefined}
      >
        <Plus className="mr-1 h-3.5 w-3.5" />
        New customer
      </Button>
      <CustomerFormDialog
        open={open}
        onOpenChange={setOpen}
        mode="create"
        orgId={orgId}
        orgLabel={orgLabel}
        subscriptionId={subscriptionId}
      />
    </>
  );
}
