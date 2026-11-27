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
  useSaveRecurringExpense,
  type RecurringExpenseRow,
} from "@/hooks/use-expenses";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";
import {
  EXPENSE_PAYMENT_METHODS,
  FREQUENCY_LABEL,
} from "@/lib/expenses/shared";
import type { PaymentMethod, RecurringFrequency } from "@/types/database";

const NO_BRANCH = "none";

interface RecurringFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recurring?: RecurringExpenseRow | null;
}

export function RecurringFormDialog({
  open,
  onOpenChange,
  recurring,
}: RecurringFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open && (
          <RecurringForm
            key={recurring?.id ?? "new"}
            recurring={recurring}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function RecurringForm({
  recurring,
  onClose,
}: {
  recurring?: RecurringExpenseRow | null;
  onClose: () => void;
}) {
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const { data: categories } = useExpenseCategories();
  const { data: branches } = useBranches();
  const saveRecurring = useSaveRecurringExpense();

  const [name, setName] = useState(recurring?.name ?? "");
  const [amount, setAmount] = useState(recurring ? String(recurring.amount) : "");
  const [categoryId, setCategoryId] = useState(recurring?.category_id ?? "");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    recurring?.payment_method ?? "cash"
  );
  const [frequency, setFrequency] = useState<RecurringFrequency>(
    recurring?.frequency ?? "monthly"
  );
  const [startDate, setStartDate] = useState(
    recurring?.start_date ?? new Date().toISOString().split("T")[0]
  );
  const [endDate, setEndDate] = useState(recurring?.end_date ?? "");
  const [branchId, setBranchId] = useState(
    recurring ? recurring.branch_id ?? NO_BRANCH : currentBranch?.id ?? NO_BRANCH
  );
  const [vendorName, setVendorName] = useState(recurring?.vendor_name ?? "");
  const [notes, setNotes] = useState(recurring?.notes ?? "");
  const activeBranches = branches?.filter((b) => b.is_active) ?? [];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const amountNum = parseFloat(amount);
    if (!name.trim()) {
      toast.error("Give this recurring expense a name");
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

    try {
      await saveRecurring.mutateAsync({
        id: recurring?.id ?? null,
        input: {
          name: name.trim(),
          amount: amountNum,
          category_id: categoryId,
          payment_method: paymentMethod,
          frequency,
          start_date: startDate,
          end_date: endDate || null,
          branch_id: branchId === NO_BRANCH ? null : branchId,
          vendor_name: vendorName.trim() || null,
          notes: notes.trim() || null,
          is_active: recurring?.is_active ?? true,
        },
      });
      toast.success(
        recurring ? "Recurring expense updated" : "Recurring expense added",
        { description: name.trim() }
      );
      onClose();
    } catch (err) {
      toast.error("Couldn't save the recurring expense", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {recurring ? "Edit Recurring Expense" : "Add Recurring Expense"}
        </DialogTitle>
        <DialogDescription>
          For things you pay regularly — rent, internet, salaries. Nothing is
          recorded automatically: we remind you when it&apos;s due and you
          confirm each payment.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="recName">Name</Label>
            <Input
              id="recName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Shop rent"
              maxLength={120}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="recAmount">Amount (GH₵)</Label>
            <Input
              id="recAmount"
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

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger>
                <SelectValue placeholder="Pick a category" />
              </SelectTrigger>
              <SelectContent>
                {categories?.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>How often?</Label>
            <Select
              value={frequency}
              onValueChange={(v) => setFrequency(v as RecurringFrequency)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(FREQUENCY_LABEL) as RecurringFrequency[]).map(
                  (f) => (
                    <SelectItem key={f} value={f}>
                      {FREQUENCY_LABEL[f]}
                    </SelectItem>
                  )
                )}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="recStart">
              {recurring ? "Start date" : "First payment due"}
            </Label>
            <Input
              id="recStart"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="recEnd">Ends (optional)</Label>
            <Input
              id="recEnd"
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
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
            <Label htmlFor="recVendor">Paid to (optional)</Label>
            <Input
              id="recVendor"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="e.g. Landlord, MTN"
            />
          </div>
        </div>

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

        <div className="space-y-1.5">
          <Label htmlFor="recNotes">Notes (optional)</Label>
          <Input
            id="recNotes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Anything worth remembering"
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saveRecurring.isPending}>
            {saveRecurring.isPending && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            {recurring ? "Save changes" : "Add recurring expense"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
