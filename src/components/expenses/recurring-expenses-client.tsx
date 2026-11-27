"use client";

import { useMemo, useState } from "react";
import {
  CalendarClock,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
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
  DialogTitle,
} from "@/components/ui/dialog";
import { RecurringFormDialog } from "@/components/expenses/recurring-form-dialog";
import {
  useDeleteRecurringExpense,
  useRecordRecurringExpense,
  useRecurringExpenses,
  useSaveRecurringExpense,
  type RecurringExpenseRow,
} from "@/hooks/use-expenses";
import { formatMoney, FREQUENCY_LABEL } from "@/lib/expenses/shared";
import { toast } from "@/lib/toast";

type DueGroup = "overdue" | "due_soon" | "upcoming" | "paused";

const GROUP_META: Record<DueGroup, { title: string; hint: string }> = {
  overdue: { title: "Overdue", hint: "These were due and haven't been recorded yet." },
  due_soon: { title: "Due soon", hint: "Coming up within the next 7 days." },
  upcoming: { title: "Upcoming", hint: "Scheduled further ahead." },
  paused: { title: "Paused", hint: "Not being tracked right now." },
};

function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-GH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function RecurringExpensesClient() {
  const { data: recurring, isLoading, error } = useRecurringExpenses();
  const recordNow = useRecordRecurringExpense();
  const saveRecurring = useSaveRecurringExpense();
  const deleteRecurring = useDeleteRecurringExpense();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringExpenseRow | null>(null);
  const [deleting, setDeleting] = useState<RecurringExpenseRow | null>(null);

  const groups = useMemo(() => {
    const today = new Date().toISOString().split("T")[0];
    const soon = new Date();
    soon.setDate(soon.getDate() + 7);
    const soonIso = soon.toISOString().split("T")[0];

    const result: Record<DueGroup, RecurringExpenseRow[]> = {
      overdue: [],
      due_soon: [],
      upcoming: [],
      paused: [],
    };
    for (const row of recurring ?? []) {
      if (!row.is_active) result.paused.push(row);
      else if (row.next_due_date < today) result.overdue.push(row);
      else if (row.next_due_date <= soonIso) result.due_soon.push(row);
      else result.upcoming.push(row);
    }
    return result;
  }, [recurring]);

  async function handleRecordNow(row: RecurringExpenseRow) {
    try {
      await recordNow.mutateAsync(row.id);
      toast.success("Expense recorded", {
        description: `${row.name} — the next due date has moved forward. See it under All Expenses.`,
      });
    } catch (err) {
      toast.error("Couldn't record the expense", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  async function handleToggleActive(row: RecurringExpenseRow, active: boolean) {
    try {
      await saveRecurring.mutateAsync({
        id: row.id,
        input: {
          name: row.name,
          amount: row.amount,
          category_id: row.category_id,
          payment_method: row.payment_method,
          frequency: row.frequency,
          start_date: row.start_date,
          end_date: row.end_date,
          branch_id: row.branch_id,
          vendor_name: row.vendor_name,
          notes: row.notes,
          is_active: active,
        },
      });
      toast.success(active ? "Recurring expense resumed" : "Recurring expense paused", {
        description: row.name,
      });
    } catch (err) {
      toast.error(
        active ? "Couldn't resume the recurring expense" : "Couldn't pause the recurring expense",
        { description: err instanceof Error ? err.message : undefined }
      );
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteRecurring.mutateAsync(deleting.id);
      toast.success("Recurring expense deleted", { description: deleting.name });
      setDeleting(null);
    } catch (err) {
      toast.error("Couldn't delete the recurring expense", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  const totalCount = recurring?.length ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">
            Recurring expenses
          </h1>
          <p className="text-sm text-muted-foreground">
            Track regular payments like rent and internet. Each one is recorded
            only when you confirm it.
          </p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus className="mr-2 h-4 w-4" /> Add Recurring
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">
          {error instanceof Error ? error.message : "Couldn't load recurring expenses"}
        </p>
      ) : totalCount === 0 ? (
        <EmptyState
          icon={<CalendarClock />}
          title="No recurring expenses yet"
          description="Add payments that repeat every week, month or year and we'll remind you when they're due."
          actions={
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="mr-2 h-4 w-4" /> Add your first one
            </Button>
          }
        />
      ) : (
        (Object.keys(GROUP_META) as DueGroup[]).map((group) => {
          const rows = groups[group];
          if (!rows.length) return null;
          return (
            <section key={group} className="space-y-2">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h2 className="text-sm font-semibold text-foreground">
                  {GROUP_META[group].title}
                </h2>
                <span className="text-xs text-muted-foreground">
                  {GROUP_META[group].hint}
                </span>
              </div>
              {rows.map((row) => (
                <Card key={row.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="break-words font-medium text-foreground">{row.name}</p>
                        {group === "overdue" && (
                          <Badge variant="destructive">Overdue</Badge>
                        )}
                        {group === "due_soon" && (
                          <Badge variant="warning">Due soon</Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatMoney(row.amount)} · {FREQUENCY_LABEL[row.frequency]}
                        {row.category?.name ? ` · ${row.category.name}` : ""}
                        {row.vendor_name ? ` · ${row.vendor_name}` : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {row.is_active
                          ? `Next due ${formatDay(row.next_due_date)}`
                          : `Paused${row.end_date ? ` · ended ${formatDay(row.end_date)}` : ""}`}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                      {row.is_active && (
                        <Button
                          size="sm"
                          variant={group === "overdue" ? "default" : "outline"}
                          disabled={recordNow.isPending}
                          onClick={() => handleRecordNow(row)}
                        >
                          {recordNow.isPending &&
                          recordNow.variables === row.id ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          ) : null}
                          Record now
                        </Button>
                      )}
                      <Switch
                        checked={row.is_active}
                        disabled={saveRecurring.isPending}
                        onCheckedChange={(checked) =>
                          handleToggleActive(row, checked)
                        }
                        aria-label={row.is_active ? "Pause" : "Resume"}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 sm:h-8 sm:w-8"
                        onClick={() => {
                          setEditing(row);
                          setFormOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                        <span className="sr-only">Edit {row.name}</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 text-destructive hover:text-destructive sm:h-8 sm:w-8"
                        onClick={() => setDeleting(row)}
                      >
                        <Trash2 className="h-4 w-4" />
                        <span className="sr-only">Delete {row.name}</span>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </section>
          );
        })
      )}

      <RecurringFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        recurring={editing}
      />

      <Dialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogTitle>Delete “{deleting?.name}”?</DialogTitle>
          <DialogDescription>
            Expenses already recorded from it keep their history — only the
            reminder schedule is removed.
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={deleteRecurring.isPending}
            >
              {deleteRecurring.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
