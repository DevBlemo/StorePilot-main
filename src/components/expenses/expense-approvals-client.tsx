"use client";

import { useState } from "react";
import { CheckCircle2, ClipboardCheck, Loader2, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { ExpenseDetailDialog } from "@/components/expenses/expense-detail-dialog";
import { ExpenseFormDialog } from "@/components/expenses/expense-form-dialog";
import {
  useApproveExpense,
  useExpenses,
  type ExpenseRow,
} from "@/hooks/use-expenses";
import { Pagination } from "@/components/ui/pagination";
import { formatMoney } from "@/lib/expenses/shared";
import { toast } from "@/lib/toast";

const PAGE_SIZE = 20;

function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-GH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function ExpenseApprovalsClient() {
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useExpenses(
    { status: "pending" },
    page,
    PAGE_SIZE
  );
  const approve = useApproveExpense();

  const [detail, setDetail] = useState<ExpenseRow | null>(null);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  async function quickApprove(expense: ExpenseRow) {
    try {
      await approve.mutateAsync(expense.id);
      toast.success("Expense approved", {
        description: `${expense.reference} · ${formatMoney(expense.amount)}`,
      });
    } catch (err) {
      toast.error("Couldn't approve the expense", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Approvals</h1>
        <p className="text-sm text-muted-foreground">
          Expenses recorded by the team that need a manager&apos;s sign-off
          before they count.
        </p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">
          {error instanceof Error ? error.message : "Couldn't load approvals"}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck />}
          title="All caught up"
          description="Nothing is waiting for approval right now."
        />
      ) : (
        <>
          <div className="space-y-2">
            {rows.map((expense) => (
              <Card
                key={expense.id}
                className="cursor-pointer transition-colors hover:bg-accent/40"
                onClick={() => setDetail(expense)}
              >
                <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words font-medium text-foreground">
                        {expense.description}
                      </p>
                      {expense.receipt_path && (
                        <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {expense.reference} · {formatDay(expense.expense_date)}
                      {expense.category?.name ? ` · ${expense.category.name}` : ""}
                      {expense.creator
                        ? ` · by ${expense.creator.first_name} ${expense.creator.last_name}`.trimEnd()
                        : ""}
                    </p>
                  </div>
                  <div
                    className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap sm:gap-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <p className="mr-auto text-lg font-bold tabular-nums text-foreground sm:mr-0">
                      {formatMoney(expense.amount)}
                    </p>
                    <Button variant="outline" size="sm" onClick={() => setDetail(expense)}>
                      Review
                    </Button>
                    <Button
                      size="sm"
                      disabled={approve.isPending}
                      onClick={() => quickApprove(expense)}
                    >
                      {approve.isPending && approve.variables === expense.id ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                      )}
                      Approve
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          <Pagination
            page={page}
            pageCount={pageCount}
            total={total}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            label="pending expenses"
          />
        </>
      )}

      <ExpenseDetailDialog
        open={!!detail}
        onOpenChange={(open) => !open && setDetail(null)}
        expense={detail}
        onEdit={(expense) => {
          setDetail(null);
          setEditing(expense);
        }}
      />
      <ExpenseFormDialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        expense={editing}
      />
    </div>
  );
}
