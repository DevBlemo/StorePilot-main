"use client";

import { AlertTriangle, Archive, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useProductUsage } from "@/hooks/use-products";
import { describeUsage } from "@/lib/products/deletion";

/**
 * Confirmation for removing a product.
 *
 * The outcome isn't the user's choice — it's decided by whether the product
 * has any history. This dialog exists to say which of the two is about to
 * happen *before* it happens, because the two are very different: one is
 * reversible (restore from Archived) and one is not.
 *
 * The verdict shown here is a preview. useDeleteProduct re-checks on confirm,
 * so a product sold while this dialog sat open gets archived rather than
 * deleted regardless of what these words said.
 */
export function DeleteProductDialog({
  product,
  onOpenChange,
  onConfirm,
  isDeleting,
}: {
  product: { id: string; name: string } | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  isDeleting: boolean;
}) {
  const { data: usage, isLoading } = useProductUsage(product?.id ?? null);

  const willArchive = usage?.used ?? true;

  return (
    <Dialog open={!!product} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : willArchive ? (
              <Archive className="h-4 w-4" />
            ) : (
              <Trash2 className="h-4 w-4 text-destructive" />
            )}
            {isLoading
              ? "Checking history…"
              : willArchive
                ? "Archive this product?"
                : "Delete this product?"}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-3 pt-1 text-sm">
              {isLoading ? (
                <p>
                  Checking whether <strong>{product?.name}</strong> has been
                  sold, purchased, or counted.
                </p>
              ) : willArchive ? (
                <>
                  <p>
                    <strong>{product?.name}</strong> has{" "}
                    {usage?.inconclusive
                      ? "history that couldn't be fully verified"
                      : `${describeUsage(usage?.reasons ?? [])} history`}
                    , so it can&apos;t be permanently deleted. It will be
                    archived: removed from the catalogue, inventory, and new
                    sales, while every past record stays intact for reporting.
                  </p>
                  {usage && usage.stockOnHand !== 0 ? (
                    <p className="flex items-start gap-2 rounded-md bg-muted p-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        {usage.stockOnHand} on hand will be written down to zero
                        with a recorded stock adjustment.
                      </span>
                    </p>
                  ) : null}
                  <p className="text-muted-foreground">
                    You can restore it later from the Archived view.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <strong>{product?.name}</strong> has never been sold,
                    purchased, counted, or adjusted, so it will be deleted
                    permanently along with its empty inventory row.
                  </p>
                  <p className="flex items-start gap-2 rounded-md bg-danger-subtle p-2 text-destructive">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>This cannot be undone.</span>
                  </p>
                </>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isDeleting}
          >
            Cancel
          </Button>
          <Button
            variant={willArchive ? "default" : "destructive"}
            onClick={onConfirm}
            disabled={isDeleting || isLoading}
          >
            {isDeleting && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
            {willArchive ? "Archive product" : "Delete permanently"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
