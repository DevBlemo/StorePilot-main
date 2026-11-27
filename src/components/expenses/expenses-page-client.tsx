"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Receipt,
  Search,
  Tags,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  TableBody,
  TableEmpty,
  TableHead,
  TableLoadingRows,
  TableShell,
} from "@/components/ui/data-table";
import { Pagination } from "@/components/ui/pagination";
import {
  DateRangePicker,
  getDateRange,
  type DateRange,
} from "@/components/reports/date-range-picker";
import { ExpenseFormDialog } from "@/components/expenses/expense-form-dialog";
import { ExpenseDetailDialog } from "@/components/expenses/expense-detail-dialog";
import { ExpenseStatusBadge } from "@/components/expenses/expense-status-badge";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  useExpenseCategories,
  useExpenses,
  type ExpenseFilters,
  type ExpenseRow,
} from "@/hooks/use-expenses";
import { usePermissions } from "@/hooks/use-permissions";
import { ExportReportButton } from "@/components/reports/export-report-button";
import { rangeLabel } from "@/lib/reports/export/types";
import {
  expensesReportDocument,
  fetchReportBudgets,
  fetchReportExpenses,
  MAX_REPORT_EXPENSES,
} from "@/lib/expenses/report";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import {
  EXPENSE_PAYMENT_METHODS,
  EXPENSE_STATUS_LABEL,
  formatMoney,
  PAYMENT_METHOD_LABEL,
} from "@/lib/expenses/shared";
import { downloadCsv, toCsv } from "@/lib/utils/csv";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { toast } from "@/lib/toast";
import type { ExpenseStatus, PaymentMethod } from "@/types/database";

const PAGE_SIZES = [20, 50, 100];
const EXPORT_CAP = 10000;

function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-GH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function ExpensesPageClient() {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const { hasBo } = usePermissions();
  const { data: categories } = useExpenseCategories(true);

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 200);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [range, setRange] = useState<DateRange>(() => getDateRange(30));
  const [amountMin, setAmountMin] = useState("");
  const [amountMax, setAmountMax] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const [detail, setDetail] = useState<ExpenseRow | null>(null);
  const [exporting, setExporting] = useState(false);

  const filters = useMemo<ExpenseFilters>(() => {
    const min = parseFloat(amountMin);
    const max = parseFloat(amountMax);
    return {
      search: debouncedSearch || undefined,
      category_id: categoryFilter,
      status: statusFilter as ExpenseStatus | "all",
      payment_method: paymentFilter as PaymentMethod | "all",
      date_from: range.from,
      date_to: range.to,
      amount_min: Number.isFinite(min) ? min : null,
      amount_max: Number.isFinite(max) ? max : null,
    };
  }, [
    debouncedSearch,
    categoryFilter,
    statusFilter,
    paymentFilter,
    range,
    amountMin,
    amountMax,
  ]);

  // Printed on the report, so it says what it was narrowed to.
  const expenseFilterLabels = [
    categoryFilter !== "all"
      ? `Category: ${categories?.find((c) => c.id === categoryFilter)?.name ?? "one category"}`
      : null,
    statusFilter !== "all" ? `Status: ${statusFilter}` : null,
    paymentFilter !== "all" ? `Paid by: ${PAYMENT_METHOD_LABEL[paymentFilter as PaymentMethod] ?? paymentFilter}` : null,
    amountMin ? `From ${amountMin}` : null,
    amountMax ? `Up to ${amountMax}` : null,
    debouncedSearch ? `Search: "${debouncedSearch}"` : null,
  ].filter((x): x is string => Boolean(x));

  const { data, isLoading, error } = useExpenses(filters, page, pageSize);
  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  // Any filter change moves back to page 1 via key comparison.
  const filterKey = JSON.stringify(filters);
  const [lastFilterKey, setLastFilterKey] = useState(filterKey);
  if (filterKey !== lastFilterKey) {
    setLastFilterKey(filterKey);
    setPage(1);
  }

  const hasActiveFilters =
    !!debouncedSearch ||
    categoryFilter !== "all" ||
    statusFilter !== "all" ||
    paymentFilter !== "all" ||
    !!amountMin ||
    !!amountMax;

  function openEdit(expense: ExpenseRow) {
    setDetail(null);
    setEditing(expense);
    setFormOpen(true);
  }

  /** Exports the whole filtered dataset (not just this page), capped at 10k. */
  async function handleExport() {
    setExporting(true);
    try {
      let q = supabase
        .from("expenses")
        .select(
          "reference, expense_date, description, amount, status, payment_method, vendor_name, category:expense_categories(name), branch:branches(name), creator:profiles!expenses_created_by_fkey(first_name, last_name)"
        )
        .order("expense_date", { ascending: false })
        .limit(EXPORT_CAP);

      if (branch) q = q.eq("branch_id", branch.id);
      if (filters.category_id !== "all") q = q.eq("category_id", filters.category_id!);
      if (filters.status !== "all") q = q.eq("status", filters.status!);
      if (filters.payment_method !== "all") q = q.eq("payment_method", filters.payment_method!);
      if (filters.date_from) q = q.gte("expense_date", filters.date_from);
      if (filters.date_to) q = q.lte("expense_date", filters.date_to);
      if (filters.amount_min != null) q = q.gte("amount", filters.amount_min);
      if (filters.amount_max != null) q = q.lte("amount", filters.amount_max);
      const term = filters.search?.replace(/[,()%\\]/g, "").trim();
      if (term) {
        q = q.or(
          `description.ilike.%${term}%,reference.ilike.%${term}%,vendor_name.ilike.%${term}%`
        );
      }

      const { data: exportRows, error: exportErr } = await q;
      if (exportErr) throw new Error(friendlyErrorMessage(exportErr));

      type ExportRow = {
        reference: string;
        expense_date: string;
        description: string;
        amount: number;
        status: string;
        payment_method: string;
        vendor_name: string | null;
        category: { name: string } | null;
        branch: { name: string } | null;
        creator: { first_name: string; last_name: string } | null;
      };

      const csv = toCsv(
        ((exportRows ?? []) as unknown as ExportRow[]).map((r) => ({
          reference: r.reference,
          date: r.expense_date,
          description: r.description,
          category: r.category?.name ?? "",
          amount: r.amount,
          payment_method: PAYMENT_METHOD_LABEL[r.payment_method] ?? r.payment_method,
          vendor: r.vendor_name ?? "",
          branch: r.branch?.name ?? "",
          recorded_by: r.creator
            ? `${r.creator.first_name} ${r.creator.last_name}`.trim()
            : "",
          status: r.status,
        })),
        [
          { key: "reference", header: "Reference" },
          { key: "date", header: "Date" },
          { key: "description", header: "Description" },
          { key: "category", header: "Category" },
          { key: "amount", header: "Amount" },
          { key: "payment_method", header: "Payment Method" },
          { key: "vendor", header: "Vendor" },
          { key: "branch", header: "Branch" },
          { key: "recorded_by", header: "Recorded By" },
          { key: "status", header: "Status" },
        ]
      );
      downloadCsv(`expenses-${range.from}-to-${range.to}.csv`, csv);
      const count = exportRows?.length ?? 0;
      toast.success("Expenses exported", {
        description: `${count} expense${count === 1 ? "" : "s"} saved to CSV.`,
      });
    } catch (err) {
      toast.error("Couldn't export the expenses", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setExporting(false);
    }
  }


  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">All expenses</h1>
          <p className="text-sm text-muted-foreground">
            Every payment the business has recorded, searchable and filterable.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportReportButton
            what="expenses"
            fixedPeriod={rangeLabel(range.from, range.to)}
            disabled={total === 0 || exporting}
            build={async () => {
              const [{ rows, truncated }, budgets] = await Promise.all([
                fetchReportExpenses(supabase, branch?.id ?? null, filters),
                fetchReportBudgets(supabase, branch?.id ?? null),
              ]);
              if (!rows.length) return null;
              return {
                doc: expensesReportDocument(rows, { from: range.from, to: range.to, budgets }),
                period: rangeLabel(range.from, range.to),
                filters: expenseFilterLabels,
                from: range.from,
                to: range.to,
                summary: `${rows.length.toLocaleString()} expenses included.`,
                warning: truncated
                  ? `Only the newest ${MAX_REPORT_EXPENSES.toLocaleString()} expenses are included. Narrow the dates for the rest.`
                  : undefined,
              };
            }}
            extras={[
              {
                label: "CSV (raw data)",
                description: "One row per expense, for other software",
                onSelect: () => void handleExport(),
              },
            ]}
          />
          {hasBo("manage_expense_budgets") && (
            <Button asChild variant="outline">
              <Link href="/expenses/categories">
                <Tags className="mr-2 h-4 w-4" /> Categories
              </Link>
            </Button>
          )}
          {hasBo("manage_expenses") && (
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="mr-2 h-4 w-4" /> Add Expense
            </Button>
          )}
        </div>
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder="Search description, reference or vendor…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:w-72"
        />
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories?.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {(Object.keys(EXPENSE_STATUS_LABEL) as ExpenseStatus[]).map((s) => (
              <SelectItem key={s} value={s}>
                {EXPENSE_STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={paymentFilter} onValueChange={setPaymentFilter}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All payment types</SelectItem>
            {EXPENSE_PAYMENT_METHODS.map((m) => (
              <SelectItem key={m.value} value={m.value}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex w-full items-center gap-1.5 sm:w-auto">
          <Input
            type="number"
            min="0"
            placeholder="Min GH₵"
            value={amountMin}
            onChange={(e) => setAmountMin(e.target.value)}
            className="h-9 min-w-0 flex-1 sm:w-24 sm:flex-none"
          />
          <span className="text-xs text-muted-foreground">–</span>
          <Input
            type="number"
            min="0"
            placeholder="Max GH₵"
            value={amountMax}
            onChange={(e) => setAmountMax(e.target.value)}
            className="h-9 min-w-0 flex-1 sm:w-24 sm:flex-none"
          />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {isLoading ? "Loading…" : `${total.toLocaleString()} expense${total === 1 ? "" : "s"} found`}
      </p>

      {error ? (
        <p className="text-sm text-destructive">
          {error instanceof Error ? error.message : "Couldn't load expenses"}
        </p>
      ) : !isLoading && rows.length === 0 ? (
        <EmptyState
          icon={hasActiveFilters ? <Search /> : <Receipt />}
          title={
            hasActiveFilters
              ? "No expenses match these filters"
              : "No expenses recorded yet"
          }
          description={
            hasActiveFilters
              ? "Try widening the date range or clearing a filter."
              : "Start tracking your business spending by recording your first expense."
          }
          actions={
            !hasActiveFilters && hasBo("manage_expenses") ? (
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="mr-2 h-4 w-4" /> Add expense
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            {/* Phones: one tappable row per expense instead of a ten-column table. */}
            <div className="divide-y border-b md:hidden">
              {isLoading ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : (
                rows.map((expense) => (
                  <button
                    key={expense.id}
                    type="button"
                    onClick={() => setDetail(expense)}
                    className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium text-foreground">
                        {expense.description}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {formatDay(expense.expense_date)}
                        {expense.category?.name && ` · ${expense.category.name}`}
                        {expense.vendor_name && ` · ${expense.vendor_name}`}
                      </p>
                      {!branch && (
                        <p className="truncate text-xs text-muted-foreground">
                          {expense.branch?.name ?? "Whole business"}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-sm font-medium tabular-nums">
                        {formatMoney(expense.amount)}
                      </span>
                      <ExpenseStatusBadge status={expense.status} />
                    </div>
                  </button>
                ))
              )}
            </div>
            <TableShell bare minWidth="64rem" className="hidden md:block">
              <TableHead>
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Reference</th>
                  <th className="px-4 py-2.5">Description</th>
                  <th className="px-4 py-2.5">Category</th>
                  {!branch && <th className="px-4 py-2.5">Branch</th>}
                  <th className="px-4 py-2.5">Paid with</th>
                  <th className="px-4 py-2.5">Recorded by</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </TableHead>
              <TableBody>
                {isLoading ? (
                  <TableLoadingRows colSpan={branch ? 9 : 10} rows={6} />
                ) : rows.length === 0 ? (
                  <TableEmpty colSpan={branch ? 9 : 10} />
                ) : (
                  rows.map((expense) => (
                    <tr
                      key={expense.id}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() => setDetail(expense)}
                    >
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {formatDay(expense.expense_date)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">
                        {expense.reference}
                      </td>
                      <td className="max-w-56 px-4 py-2.5">
                        <p className="truncate font-medium text-foreground">
                          {expense.description}
                        </p>
                        {expense.vendor_name && (
                          <p className="truncate text-xs text-muted-foreground">
                            {expense.vendor_name}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {expense.category?.name ?? "—"}
                      </td>
                      {!branch && (
                        <td className="whitespace-nowrap px-4 py-2.5">
                          {expense.branch?.name ?? "Whole business"}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {PAYMENT_METHOD_LABEL[expense.payment_method] ??
                          expense.payment_method}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {expense.creator
                          ? `${expense.creator.first_name} ${expense.creator.last_name}`.trim()
                          : "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <ExpenseStatusBadge status={expense.status} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums">
                        {formatMoney(expense.amount)}
                      </td>
                      <td
                        className="px-2 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                              <span className="sr-only">
                                Actions for {expense.reference}
                              </span>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem onClick={() => setDetail(expense)}>
                              <Receipt className="mr-2 h-3.5 w-3.5" /> View details
                            </DropdownMenuItem>
                            {hasBo("manage_expenses") &&
                              expense.status !== "cancelled" && (
                                <DropdownMenuItem onClick={() => openEdit(expense)}>
                                  <Pencil className="mr-2 h-3.5 w-3.5" /> Edit
                                </DropdownMenuItem>
                              )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))
                )}
              </TableBody>
            </TableShell>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4">
              <Pagination
                page={page}
                pageCount={pageCount}
                total={total}
                pageSize={pageSize}
                onPageChange={setPage}
                label="expenses"
                className="grow border-t-0 px-0"
              />
              <label className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                Rows per page
                <Select
                  value={String(pageSize)}
                  onValueChange={(v) => {
                    setPageSize(Number(v));
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-8 w-20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZES.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>
          </CardContent>
        </Card>
      )}

      <ExpenseFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        expense={editing}
      />
      <ExpenseDetailDialog
        open={!!detail}
        onOpenChange={(open) => !open && setDetail(null)}
        expense={detail}
        onEdit={openEdit}
      />
    </div>
  );
}
