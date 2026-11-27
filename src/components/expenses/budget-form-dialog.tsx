"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useBranches } from "@/hooks/use-branches";
import {
  useExpenseCategories,
  useSaveBudget,
  type ExpenseBudgetRow,
} from "@/hooks/use-expenses";
import { toast } from "@/lib/toast";
import type { BudgetPeriodType } from "@/types/database";

const ALL = "all";

interface BudgetFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  budget?: ExpenseBudgetRow | null;
}

export function BudgetFormDialog({
  open,
  onOpenChange,
  budget,
}: BudgetFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && (
          <BudgetForm
            key={budget?.id ?? "new"}
            budget={budget}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function BudgetForm({
  budget,
  onClose,
}: {
  budget?: ExpenseBudgetRow | null;
  onClose: () => void;
}) {
  const { data: categories } = useExpenseCategories();
  const { data: branches } = useBranches();
  const saveBudget = useSaveBudget();

  const [amount, setAmount] = useState(budget ? String(budget.amount) : "");
  const [periodType, setPeriodType] = useState<BudgetPeriodType>(
    budget?.period_type ?? "monthly"
  );
  const [categoryId, setCategoryId] = useState(budget?.category_id ?? ALL);
  const [branchId, setBranchId] = useState(budget?.branch_id ?? ALL);

  const activeBranches = branches?.filter((b) => b.is_active) ?? [];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const amountNum = parseFloat(amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      toast.error("Enter a spending limit above zero");
      return;
    }

    try {
      await saveBudget.mutateAsync({
        id: budget?.id ?? null,
        input: {
          amount: amountNum,
          period_type: periodType,
          category_id: categoryId === ALL ? null : categoryId,
          branch_id: branchId === ALL ? null : branchId,
        },
      });
      toast.success(budget ? "Budget updated" : "Budget set");
      onClose();
    } catch (err) {
      toast.error("Couldn't save the budget", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{budget ? "Edit Budget" : "Set a Budget"}</DialogTitle>
        <DialogDescription>
          Decide how much the business should spend, and we&apos;ll warn you as
          you get close to the limit.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="budgetAmount">Spending limit (GH₵)</Label>
            <Input
              id="budgetAmount"
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label>Period</Label>
            <Select
              value={periodType}
              onValueChange={(v) => setPeriodType(v as BudgetPeriodType)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="monthly">Every month</SelectItem>
                <SelectItem value="quarterly">Every quarter</SelectItem>
                <SelectItem value="yearly">Every year</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Category</Label>
          <Select value={categoryId} onValueChange={setCategoryId}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All spending</SelectItem>
              {categories?.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Choose a category to limit one kind of spending, or “All spending”
            for an overall budget.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label>Branch</Label>
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Whole business</SelectItem>
              {activeBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saveBudget.isPending}>
            {saveBudget.isPending && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            {budget ? "Save changes" : "Set budget"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
