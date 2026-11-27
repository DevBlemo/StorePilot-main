"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BranchFormDialog } from "@/components/admin/branch-form-dialog";

interface Props {
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
}

export function NewBranchButton({ orgId, orgLabel, subscriptionId }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="mr-1 h-3.5 w-3.5" />
        New branch
      </Button>
      <BranchFormDialog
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
