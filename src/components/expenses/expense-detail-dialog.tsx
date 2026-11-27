"use client";

import { useState } from "react";
import { CheckCircle2, CircleX, Eye, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ExpenseStatusBadge } from "@/components/expenses/expense-status-badge";
import { ExpenseHistory } from "@/components/expenses/expense-history";
import {
  useApproveExpense,
  useCancelExpense,
  useRejectExpense,
  type ExpenseRow,
} from "@/hooks/use-expenses";
import { usePermissions } from "@/hooks/use-permissions";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { receiptSignedUrl } from "@/lib/expenses/receipts";
import { formatMoney, PAYMENT_METHOD_LABEL } from "@/lib/expenses/shared";
import { toast } from "@/lib/toast";

function personName(p: { first_name: string; last_name: string } | null): string {
  if (!p) return "—";
  return `${p.first_name} ${p.last_name}`.trim() || "—";
}

function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-GH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatStamp(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("en-GH") : "—";
}

interface ExpenseDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  expense: ExpenseRow | null;
  onEdit?: (expense: ExpenseRow) => void;
}

export function ExpenseDetailDialog({
  open,
  onOpenChange,
  expense,
  onEdit,
}: ExpenseDetailDialogProps) {
  const supabase = useSupabase();
  const { hasBo } = usePermissions();
  const userId = useAuthStore((s) => s.user?.id);

  const approve = useApproveExpense();
  const reject = useRejectExpense();
  const cancel = useCancelExpense();

  const [mode, setMode] = useState<"view" | "reject" | "cancel">("view");
  const [reason, setReason] = useState("");
  const [openingReceipt, setOpeningReceipt] = useState(false);

  if (!expense) return null;

  const canApprove = hasBo("approve_expenses");
  const canManage = hasBo("manage_expenses");
  const isOwn = expense.created_by === userId;
  const canEdit =
    canManage &&
    expense.status !== "cancelled" &&
    (canApprove || (isOwn && expense.status !== "approved"));
  const canCancel =
    canManage && expense.status !== "cancelled" && (canApprove || isOwn);
  const isPending = approve.isPending || reject.isPending || cancel.isPending;

  function reset() {
    setMode("view");
    setReason("");
  }

  function close(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  async function run(
    action: () => Promise<unknown>,
    messages: { success: string; failure: string }
  ) {
    try {
      await action();
      toast.success(messages.success, { description: expense?.reference });
      reset();
      onOpenChange(false);
    } catch (err) {
      toast.error(messages.failure, {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  async function openReceipt() {
    if (!expense?.receipt_path) return;
    setOpeningReceipt(true);
    try {
      const url = await receiptSignedUrl(supabase, expense.receipt_path);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error("Couldn't open the receipt", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setOpeningReceipt(false);
    }
  }

  const rows: { label: string; value: React.ReactNode }[] = [
    { label: "Date", value: formatDay(expense.expense_date) },
    { label: "Category", value: expense.category?.name ?? "—" },
    {
      label: "Paid with",
      value: PAYMENT_METHOD_LABEL[expense.payment_method] ?? expense.payment_method,
    },
    { label: "Paid to", value: expense.vendor_name || "—" },
    { label: "Branch", value: expense.branch?.name ?? "Whole business" },
    { label: "Recorded by", value: personName(expense.creator) },
    { label: "Recorded at", value: formatStamp(expense.created_at) },
  ];

  if (expense.status === "approved") {
    rows.push(
      { label: "Approved by", value: personName(expense.approver) },
      { label: "Approved at", value: formatStamp(expense.approved_at) }
    );
  }
  if (expense.status === "rejected" && expense.rejection_reason) {
    rows.push({ label: "Rejected because", value: expense.rejection_reason });
  }
  if (expense.status === "cancelled") {
    rows.push(
      { label: "Cancelled at", value: formatStamp(expense.cancelled_at) },
      { label: "Cancelled because", value: expense.cancel_reason || "—" }
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {expense.reference}
            <ExpenseStatusBadge status={expense.status} />
          </DialogTitle>
          <DialogDescription>{expense.description}</DialogDescription>
        </DialogHeader>

        <p className="break-words text-2xl font-bold text-foreground sm:text-3xl">
          {formatMoney(expense.amount)}
        </p>

        <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.label} className="flex justify-between gap-3 sm:block">
              <p className="shrink-0 text-xs text-muted-foreground">{row.label}</p>
              <p className="min-w-0 break-words text-right font-medium text-foreground sm:text-left">
                {row.value}
              </p>
            </div>
          ))}
        </div>

        {expense.notes && (
          <p className="break-words rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
            {expense.notes}
          </p>
        )}

        {expense.receipt_path && (
          <Button
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={openReceipt}
            disabled={openingReceipt}
          >
            {openingReceipt ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Eye className="mr-2 h-4 w-4" />
            )}
            View receipt
          </Button>
        )}

        {mode === "view" && <ExpenseHistory expenseId={expense.id} />}

        {mode !== "view" ? (
          <div className="space-y-3">
            <Separator />
            <div className="space-y-1.5">
              <Label htmlFor="expReason">
                {mode === "reject"
                  ? "Why is this being rejected?"
                  : "Why is this being cancelled?"}
              </Label>
              <Input
                id="expReason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  mode === "reject"
                    ? "e.g. No receipt attached"
                    : "e.g. Recorded twice by mistake"
                }
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={reset} disabled={isPending}>
                Back
              </Button>
              <Button
                variant="destructive"
                disabled={isPending || (mode === "reject" && !reason.trim())}
                onClick={() =>
                  run(
                    () =>
                      mode === "reject"
                        ? reject.mutateAsync({ id: expense.id, reason })
                        : cancel.mutateAsync({ id: expense.id, reason }),
                    mode === "reject"
                      ? {
                          success: "Expense rejected",
                          failure: "Couldn't reject the expense",
                        }
                      : {
                          success: "Expense cancelled",
                          failure: "Couldn't cancel the expense",
                        }
                  )
                }
              >
                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {mode === "reject" ? "Reject expense" : "Cancel expense"}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <DialogFooter className="flex-wrap gap-2">
            {canCancel && (
              <Button
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={() => setMode("cancel")}
              >
                <CircleX className="mr-2 h-4 w-4" /> Cancel expense
              </Button>
            )}
            {canEdit && onEdit && (
              <Button variant="outline" onClick={() => onEdit(expense)}>
                <Pencil className="mr-2 h-4 w-4" /> Edit
              </Button>
            )}
            {canApprove && expense.status === "pending" && (
              <>
                <Button
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setMode("reject")}
                >
                  Reject
                </Button>
                <Button
                  disabled={isPending}
                  onClick={() =>
                    run(() => approve.mutateAsync(expense.id), {
                      success: "Expense approved",
                      failure: "Couldn't approve the expense",
                    })
                  }
                >
                  {approve.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                  )}
                  Approve
                </Button>
              </>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
