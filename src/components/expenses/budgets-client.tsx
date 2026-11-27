"use client";

import { useMemo, useState } from "react";
import { Loader2, Pencil, PiggyBank, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BudgetProgress,
  budgetScopeLabel,
} from "@/components/expenses/budget-progress";
import { BudgetFormDialog } from "@/components/expenses/budget-form-dialog";
import {
  useBudgetUtilization,
  useDeleteBudget,
  useExpenseBudgets,
  type ExpenseBudgetRow,
} from "@/hooks/use-expenses";
import { toast } from "@/lib/toast";

export function BudgetsClient() {
  const budgets = useExpenseBudgets();
  const utilization = useBudgetUtilization();
  const deleteBudget = useDeleteBudget();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseBudgetRow | null>(null);
  const [deleting, setDeleting] = useState<ExpenseBudgetRow | null>(null);

  const utilizationById = useMemo(() => {
    const map = new Map(utilization.data?.map((u) => [u.id, u]));
    return map;
  }, [utilization.data]);

  const isLoading = budgets.isLoading || utilization.isLoading;
  const rows = budgets.data ?? [];

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteBudget.mutateAsync(deleting.id);
      toast.success("Budget removed", {
        description: budgetScopeLabel({
          category_name: deleting.category?.name ?? null,
          branch_name: deleting.branch?.name ?? null,
        }),
      });
      setDeleting(null);
    } catch (err) {
      toast.error("Couldn't remove the budget", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Budgets</h1>
          <p className="text-sm text-muted-foreground">
            Set spending limits and keep an eye on how much is left.
          </p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus className="mr-2 h-4 w-4" /> Set Budget
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : budgets.error ? (
        <p className="text-sm text-destructive">
          {budgets.error instanceof Error
            ? budgets.error.message
            : "Couldn't load budgets"}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<PiggyBank />}
          title="No budgets set yet"
          description="Start with an overall monthly limit to see when spending runs high."
          actions={
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="mr-2 h-4 w-4" /> Set your first budget
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {rows.map((budget) => {
            const usage = utilizationById.get(budget.id);
            return (
              <Card key={budget.id}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 grow">
                      {usage ? (
                        <BudgetProgress budget={usage} />
                      ) : (
                        <p className="text-sm font-medium text-foreground">
                          {budgetScopeLabel({
                            category_name: budget.category?.name ?? null,
                            branch_name: budget.branch?.name ?? null,
                          })}
                          {!budget.is_active && (
                            <span className="ml-2 text-xs text-muted-foreground">
                              (inactive)
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 sm:h-8 sm:w-8"
                        onClick={() => {
                          setEditing(budget);
                          setFormOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                        <span className="sr-only">Edit budget</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 text-destructive hover:text-destructive sm:h-8 sm:w-8"
                        onClick={() => setDeleting(budget)}
                      >
                        <Trash2 className="h-4 w-4" />
                        <span className="sr-only">Remove budget</span>
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <BudgetFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        budget={editing}
      />

      <Dialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove this budget?</DialogTitle>
            <DialogDescription>
              This only removes the spending limit — no expense records are
              touched.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={deleteBudget.isPending}
            >
              {deleteBudget.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Remove budget
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
