"use client";

import { useState } from "react";
import { Pencil, Trash2, Loader2, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { useCategories, useDeleteCategory } from "@/hooks/use-categories";
import { CategoryForm } from "@/components/products/category-form";
import { toast } from "@/lib/toast";
import type { Category } from "@/types/database";

export function CategoryList() {
  const { data: categories, isLoading, error } = useCategories();
  const deleteCategory = useDeleteCategory();
  const [editingId, setEditingId] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md bg-danger-subtle px-4 py-3 text-sm text-destructive">
        Failed to load categories: {error.message}
      </div>
    );
  }

  if (!categories || categories.length === 0) {
    return (
      <EmptyState
        icon={<FolderOpen />}
        title="No categories yet"
        description="Add your first category above to organise products."
      />
    );
  }

  return (
    <div className="space-y-1">
      {categories.map((cat) => (
        <CategoryRow
          key={cat.id}
          category={cat}
          isEditing={editingId === cat.id}
          onEdit={() => setEditingId(cat.id)}
          onCancelEdit={() => setEditingId(null)}
          onDelete={() =>
            deleteCategory.mutate(cat.id, {
              onSuccess: () =>
                toast.success("Category deleted", { description: cat.name }),
              onError: (err) =>
                toast.error("Couldn't delete the category", {
                  description: err.message,
                }),
            })
          }
          isDeleting={
            deleteCategory.isPending &&
            deleteCategory.variables === cat.id
          }
        />
      ))}
    </div>
  );
}

function CategoryRow({
  category,
  isEditing,
  onEdit,
  onCancelEdit,
  onDelete,
  isDeleting,
}: {
  category: Category;
  isEditing: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onDelete: () => void;
  isDeleting: boolean;
}) {
  if (isEditing) {
    return (
      <div className="rounded-lg border border-border bg-card p-3">
        <CategoryForm
          category={category}
          onSuccess={onCancelEdit}
          onCancel={onCancelEdit}
        />
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 sm:px-4 sm:py-3 hover:bg-muted/30 transition-colors">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent text-brand-text text-xs font-bold">
          {category.name.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground truncate">
            {category.name}
          </p>
          {category.description && (
            <p className="text-xs text-muted-foreground truncate">
              {category.description}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <Badge variant="secondary" className="text-xs">
          #{category.sort_order}
        </Badge>
        <Button variant="ghost" size="icon" onClick={onEdit} aria-label="Edit category" className="h-10 w-10 sm:h-8 sm:w-8">
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={onDelete}
          disabled={isDeleting}
          aria-label="Delete category"
          className="h-10 w-10 sm:h-8 sm:w-8 text-destructive hover:text-destructive"
        >
          {isDeleting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Trash2 className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
    </div>
  );
}
