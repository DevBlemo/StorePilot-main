"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useCreateCategory,
  useUpdateCategory,
  type CategoryInsert,
} from "@/hooks/use-categories";
import { toast } from "@/lib/toast";
import type { Category } from "@/types/database";

interface CategoryFormProps {
  category?: Category | null;
  onSuccess?: () => void;
  onCancel?: () => void;
}

export function CategoryForm({
  category,
  onSuccess,
  onCancel,
}: CategoryFormProps) {
  const isEditing = !!category;
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(
    category?.description ?? ""
  );

  const createCategory = useCreateCategory();
  const updateCategory = useUpdateCategory();
  const isPending = createCategory.isPending || updateCategory.isPending;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    try {
      if (isEditing && category) {
        await updateCategory.mutateAsync({
          id: category.id,
          name: trimmedName,
          description: description.trim() || undefined,
        });
      } else {
        const input: CategoryInsert = {
          name: trimmedName,
          description: description.trim() || undefined,
        };
        await createCategory.mutateAsync(input);
      }
    } catch (err) {
      toast.error(
        isEditing ? "Couldn't update the category" : "Couldn't add the category",
        { description: err instanceof Error ? err.message : String(err) }
      );
      return;
    }

    toast.success(isEditing ? "Category updated" : "Category added", {
      description: trimmedName,
    });
    setName("");
    setDescription("");
    onSuccess?.();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="categoryName">Category name</Label>
        <Input
          id="categoryName"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Beverages"
          required
          disabled={isPending}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="categoryDesc">Description (optional)</Label>
        <Input
          id="categoryDesc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Short description"
          disabled={isPending}
        />
      </div>

      <div className="flex gap-2 pt-1">
        <Button type="submit" size="sm" disabled={isPending || !name.trim()}>
          {isPending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
          {isEditing ? "Update" : "Add Category"}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onCancel}
            disabled={isPending}
          >
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
