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
  ProductFormDialog,
  type BranchOption,
  type CategoryOption,
  type ProductFormSeed,
} from "@/components/admin/product-form-dialog";
import {
  adminArchiveProductAction,
  adminRestoreProductAction,
} from "@/lib/admin/products-actions";
import { toast } from "@/lib/toast";

interface Props {
  product: {
    id: string;
    branch_id: string;
    category_id: string | null;
    name: string;
    description: string | null;
    base_price: number;
    cost_price: number;
    tax_rate: number;
    unit: string;
    track_inventory: boolean;
    track_expiry: boolean;
    is_active: boolean;
  };
  orgId: string;
  orgLabel: string;
  subscriptionId: string;
  branches: BranchOption[];
  categories: CategoryOption[];
}

export function ProductRowActions({
  product,
  orgId,
  orgLabel,
  subscriptionId,
  branches,
  categories,
}: Props) {
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const archived = !product.is_active;

  const seed: ProductFormSeed = {
    id: product.id,
    branch_id: product.branch_id,
    category_id: product.category_id ?? "",
    name: product.name,
    description: product.description ?? "",
    base_price: String(product.base_price ?? 0),
    cost_price: String(product.cost_price ?? 0),
    tax_rate: String(product.tax_rate ?? 0),
    unit: product.unit ?? "each",
    track_inventory: product.track_inventory,
    track_expiry: product.track_expiry,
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
                const res = await adminRestoreProductAction(
                  product.id,
                  orgId,
                  subscriptionId
                );
                if (!res.ok) {
                  toast.error("Couldn't restore the product", { description: res.error });
                  return;
                }
                toast.success("Product restored", { description: product.name });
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

      <ProductFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        mode="edit"
        orgId={orgId}
        orgLabel={orgLabel}
        subscriptionId={subscriptionId}
        branches={branches}
        categories={categories}
        seed={seed}
      />

      <DestructiveConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Archive ${product.name}`}
        description={
          <>
            <p>
              Archiving deactivates the product. It disappears from the POS
              catalog but stays in reporting and historical order joins.
              Restore is available from this menu.
            </p>
            <p>The tenant sees this in their audit log with your reason.</p>
          </>
        }
        confirmationText={product.name}
        confirmationLabel="Type the product name to confirm"
        confirmLabel="Archive"
        successTitle="Product archived"
        errorTitle="Couldn't archive the product"
        onConfirm={async ({ reason }) => {
          const res = await adminArchiveProductAction(
            product.id,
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
