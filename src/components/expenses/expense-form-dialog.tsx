"use client";

import { useRef, useState } from "react";
import { Loader2, Paperclip, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  useCreateExpense,
  useCreateExpenseCategory,
  useExpenseCategories,
  useUpdateExpense,
  type ExpenseRow,
} from "@/hooks/use-expenses";
import { toast } from "@/lib/toast";
import { usePermissions } from "@/hooks/use-permissions";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { uploadReceipt, validateReceiptFile } from "@/lib/expenses/receipts";
import { EXPENSE_PAYMENT_METHODS } from "@/lib/expenses/shared";
import type { PaymentMethod } from "@/types/database";

const NO_BRANCH = "none";

function todayIso(): string {
  return new Date().toISOString().split("T")[0];
}

interface ExpenseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present = edit mode. */
  expense?: ExpenseRow | null;
}

export function ExpenseFormDialog({
  open,
  onOpenChange,
  expense,
}: ExpenseFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open && (
          <ExpenseForm
            key={expense?.id ?? "new"}
            expense={expense}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ExpenseForm({
  expense,
  onClose,
}: {
  expense?: ExpenseRow | null;
  onClose: () => void;
}) {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const { isOrgAdmin, hasBo } = usePermissions();
  const { data: categories, refetch: refetchCategories } = useExpenseCategories();
  const { data: branches } = useBranches();

  const createExpense = useCreateExpense();
  const updateExpense = useUpdateExpense();
  const createCategory = useCreateExpenseCategory();

  const [expenseDate, setExpenseDate] = useState(
    expense?.expense_date ?? todayIso()
  );
  const [amount, setAmount] = useState(
    expense ? String(expense.amount) : ""
  );
  const [categoryId, setCategoryId] = useState(expense?.category_id ?? "");
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [description, setDescription] = useState(expense?.description ?? "");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    expense?.payment_method ?? "cash"
  );
  const [branchId, setBranchId] = useState(
    expense ? expense.branch_id ?? NO_BRANCH : currentBranch?.id ?? NO_BRANCH
  );
  const [vendorName, setVendorName] = useState(expense?.vendor_name ?? "");
  const [notes, setNotes] = useState(expense?.notes ?? "");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isPending = createExpense.isPending || updateExpense.isPending || uploading;
  const amountNum = parseFloat(amount);
  const activeBranches = branches?.filter((b) => b.is_active) ?? [];
  const existingReceipt = !removeReceipt ? expense?.receipt_path ?? null : null;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    if (file) {
      const invalid = validateReceiptFile(file);
      if (invalid) {
        toast.error("Couldn't attach the receipt", { description: invalid });
        e.target.value = "";
        return;
      }
    }
    setReceiptFile(file);
  }

  function closeAddCategory() {
    setAddingCategory(false);
    setNewCategoryName("");
  }

  async function handleAddCategory() {
    const name = newCategoryName.trim().replace(/\s+/g, " ");
    if (!name) {
      toast.error("Type a name for the category");
      return;
    }

    // Already in the list: pick it rather than fail on the duplicate.
    const match = categories?.find(
      (c) => c.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (match) {
      setCategoryId(match.id);
      closeAddCategory();
      return;
    }

    try {
      const created = await createCategory.mutateAsync({ name });
      // Reload first: the dropdown can only show a category it has in its list.
      await refetchCategories();
      if (created.ok && created.id) setCategoryId(created.id);
      closeAddCategory();
      toast.success("Category added", { description: name });
    } catch (err) {
      toast.error("Couldn't add the category", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (addingCategory && newCategoryName.trim()) {
      toast.error("Add your new category first", {
        description: "Tap Add next to the name, or Cancel to pick from the list.",
      });
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      toast.error("Enter an amount above zero");
      return;
    }
    if (!categoryId) {
      toast.error("Pick a category");
      return;
    }
    if (!description.trim()) {
      toast.error("Describe what the money was spent on");
      return;
    }

    try {
      let receiptPath = existingReceipt;
      if (receiptFile && orgId) {
        setUploading(true);
        try {
          receiptPath = await uploadReceipt({
            supabase,
            orgId,
            file: receiptFile,
          });
        } finally {
          setUploading(false);
        }
      }

      const input = {
        expense_date: expenseDate,
        amount: amountNum,
        category_id: categoryId,
        description: description.trim(),
        payment_method: paymentMethod,
        branch_id: branchId === NO_BRANCH ? null : branchId,
        vendor_name: vendorName.trim() || null,
        receipt_path: receiptPath,
        notes: notes.trim() || null,
      };

      if (expense) {
        await updateExpense.mutateAsync({ id: expense.id, input });
        toast.success("Expense updated", { description: expense.reference });
      } else {
        await createExpense.mutateAsync(input);
        toast.success("Expense recorded");
      }
      onClose();
    } catch (err) {
      toast.error("Couldn't save the expense", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{expense ? "Edit Expense" : "Record an Expense"}</DialogTitle>
        <DialogDescription>
          {expense
            ? `Update ${expense.reference}. Changes are kept in the audit history.`
            : "Note down money the business spent — rent, fuel, salaries, anything."}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="expDate">Date</Label>
            <Input
              id="expDate"
              type="date"
              value={expenseDate}
              max={todayIso()}
              onChange={(e) => setExpenseDate(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expAmount">Amount (GH₵)</Label>
            <Input
              id="expAmount"
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={addingCategory ? "expNewCategory" : undefined}>
              Category
            </Label>
            {hasBo("manage_expense_budgets") && !addingCategory && (
              <button
                type="button"
                onClick={() => setAddingCategory(true)}
                className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-primary hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Add new
              </button>
            )}
          </div>
          {addingCategory ? (
            <div className="flex gap-2">
              <Input
                id="expNewCategory"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                onKeyDown={(e) => {
                  // Enter adds the category; it must not submit the expense.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (!createCategory.isPending) void handleAddCategory();
                  }
                }}
                placeholder="e.g. Staff lunch"
                maxLength={80}
                autoFocus
                className="min-w-0 flex-1"
              />
              <Button
                type="button"
                onClick={handleAddCategory}
                disabled={createCategory.isPending}
              >
                {createCategory.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Add
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={closeAddCategory}
                disabled={createCategory.isPending}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger>
                <SelectValue placeholder="What kind of expense is this?" />
              </SelectTrigger>
              <SelectContent>
                {categories?.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="expDesc">Description</Label>
          <Input
            id="expDesc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. July electricity bill for the shop"
            maxLength={300}
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Paid with</Label>
            <Select
              value={paymentMethod}
              onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXPENSE_PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expVendor">Paid to (optional)</Label>
            <Input
              id="expVendor"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="e.g. ECG, landlord, courier"
            />
          </div>
        </div>

        {isOrgAdmin && (
          <div className="space-y-1.5">
            <Label>Branch</Label>
            <Select value={branchId} onValueChange={setBranchId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_BRANCH}>Whole business</SelectItem>
                {activeBranches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="expReceipt">Receipt (optional)</Label>
          {existingReceipt && !receiptFile ? (
            <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
              <span className="flex items-center gap-2 text-muted-foreground">
                <Paperclip className="h-4 w-4" /> Receipt attached
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-destructive hover:text-destructive"
                onClick={() => setRemoveReceipt(true)}
              >
                <X className="mr-1 h-3.5 w-3.5" /> Remove
              </Button>
            </div>
          ) : (
            <Input
              id="expReceipt"
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={handleFileChange}
            />
          )}
          <p className="text-xs text-muted-foreground">
            A photo or PDF of the receipt or invoice, up to 10 MB.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="expNotes">Notes (optional)</Label>
          <Textarea
            id="expNotes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Anything worth remembering about this payment"
            rows={2}
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {expense ? "Save changes" : "Record expense"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
