"use client";

import { useState } from "react";
import { Loader2, Pencil, Plus, Tags, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CategoryFormDialog } from "@/components/expenses/category-form-dialog";
import {
  useDeleteExpenseCategory,
  useExpenseCategories,
  useUpdateExpenseCategory,
} from "@/hooks/use-expenses";
import { toast } from "@/lib/toast";
import type { ExpenseCategory } from "@/types/database";

export function ExpenseCategoriesClient() {
  const { data: categories, isLoading, error } = useExpenseCategories(true);
  const updateCategory = useUpdateExpenseCategory();
  const deleteCategory = useDeleteExpenseCategory();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseCategory | null>(null);
  const [deleting, setDeleting] = useState<ExpenseCategory | null>(null);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(category: ExpenseCategory) {
    setEditing(category);
    setFormOpen(true);
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteCategory.mutateAsync(deleting.id);
      toast.success("Category deleted", { description: deleting.name });
      setDeleting(null);
    } catch (err) {
      toast.error("Couldn't delete the category", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">
            Expense categories
          </h1>
          <p className="text-sm text-muted-foreground">
            Group your spending so reports can show where the money goes.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" /> Add Category
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">
          {error instanceof Error ? error.message : "Couldn't load categories"}
        </p>
      ) : !categories?.length ? (
        <EmptyState
          icon={<Tags />}
          title="No categories yet"
          description="Add your first category to start organising business spending."
          actions={
            <Button onClick={openCreate}>
              <Plus className="mr-2 h-4 w-4" /> Add category
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {categories.map((category) => (
            <Card key={category.id}>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-words font-medium text-foreground">{category.name}</p>
                    {category.is_system && (
                      <Badge variant="secondary">Default</Badge>
                    )}
                    {!category.is_active && (
                      <Badge variant="outline">Inactive</Badge>
                    )}
                  </div>
                  {category.description && (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {category.description}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                  <Switch
                    checked={category.is_active}
                    disabled={updateCategory.isPending}
                    onCheckedChange={(checked) =>
                      updateCategory.mutate(
                        {
                          id: category.id,
                          input: { is_active: checked },
                        },
                        {
                          onSuccess: () =>
                            toast.success(
                              checked ? "Category activated" : "Category deactivated",
                              { description: category.name }
                            ),
                          onError: (err) =>
                            toast.error("Couldn't update the category", {
                              description: err.message,
                            }),
                        }
                      )
                    }
                    aria-label={
                      category.is_active
                        ? `Deactivate ${category.name}`
                        : `Activate ${category.name}`
                    }
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 sm:h-8 sm:w-8"
                    onClick={() => openEdit(category)}
                  >
                    <Pencil className="h-4 w-4" />
                    <span className="sr-only">Edit {category.name}</span>
                  </Button>
                  {!category.is_system && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 text-destructive hover:text-destructive sm:h-8 sm:w-8"
                      onClick={() => setDeleting(category)}
                    >
                      <Trash2 className="h-4 w-4" />
                      <span className="sr-only">Delete {category.name}</span>
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <CategoryFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        category={editing}
      />

      <Dialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete “{deleting?.name}”?</DialogTitle>
            <DialogDescription>
              This only works for categories with no expenses recorded against
              them. If it has history, deactivate it instead.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={deleteCategory.isPending}
            >
              {deleteCategory.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Delete category
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
