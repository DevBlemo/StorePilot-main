"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useCreateExpenseCategory,
  useUpdateExpenseCategory,
} from "@/hooks/use-expenses";
import { toast } from "@/lib/toast";
import type { ExpenseCategory } from "@/types/database";

interface CategoryFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present = edit mode. */
  category?: ExpenseCategory | null;
}

export function CategoryFormDialog({
  open,
  onOpenChange,
  category,
}: CategoryFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && (
          <CategoryForm
            key={category?.id ?? "new"}
            category={category}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CategoryForm({
  category,
  onClose,
}: {
  category?: ExpenseCategory | null;
  onClose: () => void;
}) {
  const createCategory = useCreateExpenseCategory();
  const updateCategory = useUpdateExpenseCategory();
  const isPending = createCategory.isPending || updateCategory.isPending;

  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Give the category a name");
      return;
    }

    try {
      if (category) {
        await updateCategory.mutateAsync({
          id: category.id,
          input: { name: name.trim(), description: description.trim() || null },
        });
      } else {
        await createCategory.mutateAsync({
          name: name.trim(),
          description: description.trim() || null,
        });
      }
      toast.success(category ? "Category updated" : "Category added", {
        description: name.trim(),
      });
      onClose();
    } catch (err) {
      toast.error("Couldn't save the category", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{category ? "Edit Category" : "Add Category"}</DialogTitle>
        <DialogDescription>
          Categories group your spending so you can see where the money goes.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="catName">Name</Label>
          <Input
            id="catName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Generator Fuel"
            maxLength={80}
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="catDesc">Description (optional)</Label>
          <Input
            id="catDesc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What kind of spending belongs here?"
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {category ? "Save changes" : "Add category"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
