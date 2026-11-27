"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ProductFormDialog,
  type BranchOption,
  type CategoryOption,
} from "@/components/admin/product-form-dialog";

interface Props {
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
  branches: BranchOption[];
  categories: CategoryOption[];
}

export function NewProductButton({
  orgId,
  orgLabel,
  subscriptionId,
  branches,
  categories,
}: Props) {
  const [open, setOpen] = useState(false);
  const disabled = branches.length === 0;

  return (
    <>
      <Button
        size="sm"
        onClick={() => setOpen(true)}
        disabled={disabled}
        title={disabled ? "Org has no branches yet" : undefined}
      >
        <Plus className="mr-1 h-3.5 w-3.5" />
        New product
      </Button>
      <ProductFormDialog
        open={open}
        onOpenChange={setOpen}
        mode="create"
        orgId={orgId}
        orgLabel={orgLabel}
        subscriptionId={subscriptionId}
        branches={branches}
        categories={categories}
      />
    </>
  );
}
