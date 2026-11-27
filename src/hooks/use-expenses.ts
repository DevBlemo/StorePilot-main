"use client";

/**
 * Expense module data layer. Follows the house hook conventions
 * (use-stocktakes.ts): key factory, browser Supabase reads, branch scope
 * from the auth store baked into query keys, server actions for writes,
 * friendlyErrorMessage on all errors.
 *
 * Reads:
 *  - list        → server-side pagination + filtering (PostgREST .range)
 *  - analytics   → SECURITY INVOKER report RPCs (00078), so numbers are
 *                  aggregated in Postgres and never depend on page size.
 *
 * Invalidation: every mutation invalidates expenseKeys.all — the module's
 * whole subtree (list, summary, budgets…) — and nothing outside it.
 */

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import {
  approveExpenseAction,
  cancelExpenseAction,
  createExpenseAction,
  createExpenseCategoryAction,
  deleteBudgetAction,
  deleteExpenseCategoryAction,
  deleteRecurringExpenseAction,
  recordRecurringExpenseAction,
  rejectExpenseAction,
  saveBudgetAction,
  saveRecurringExpenseAction,
  updateExpenseAction,
  updateExpenseCategoryAction,
  type BudgetInput,
  type ExpenseInput,
  type RecurringExpenseInput,
} from "@/lib/expenses/actions";
import type {
  Expense,
  ExpenseBudget,
  ExpenseCategory,
  ExpenseStatus,
  PaymentMethod,
  RecurringExpense,
} from "@/types/database";

/* ── Types ───────────────────────────────────────────────────────────── */

export type ExpenseFilters = {
  search?: string;
  category_id?: string | "all";
  status?: ExpenseStatus | "all";
  payment_method?: PaymentMethod | "all";
  date_from?: string;
  date_to?: string;
  amount_min?: number | null;
  amount_max?: number | null;
  recurring_only?: boolean;
};

type NameRef = { name: string } | null;
type PersonRef = { first_name: string; last_name: string } | null;

export type ExpenseRow = Expense & {
  category: NameRef;
  branch: NameRef;
  creator: PersonRef;
  approver: PersonRef;
};

export type ExpenseSummary = {
  total: number;
  count: number;
  avg_daily: number;
  prev_total: number;
  largest: {
    id: string;
    description: string;
    amount: number;
    expense_date: string;
    category_name: string | null;
  } | null;
  pending_total: number;
  pending_count: number;
};

export type ExpenseTrendPoint = { bucket: string; total: number; count: number };

export type ExpenseBreakdownRow = {
  key_id: string;
  label: string;
  total: number;
  count: number;
};

export type BreakdownDimension =
  | "category"
  | "branch"
  | "payment_method"
  | "staff"
  | "vendor";

export type BudgetUtilizationRow = {
  id: string;
  branch_id: string | null;
  branch_name: string | null;
  category_id: string | null;
  category_name: string | null;
  period_type: "monthly" | "quarterly" | "yearly";
  amount: number;
  period_start: string;
  period_end: string;
  spent: number;
  pct_used: number;
};

export type RecurringExpenseRow = RecurringExpense & {
  category: NameRef;
  branch: NameRef;
};

export type ExpenseBudgetRow = ExpenseBudget & {
  category: NameRef;
  branch: NameRef;
};

/* ── Keys ────────────────────────────────────────────────────────────── */

export const expenseKeys = {
  all: ["expenses"] as const,
  list: (branchId: string | null, filters: ExpenseFilters, page: number, pageSize: number) =>
    [...expenseKeys.all, "list", branchId ?? "all", filters, page, pageSize] as const,
  summary: (branchId: string | null, from: string, to: string) =>
    [...expenseKeys.all, "summary", branchId ?? "all", from, to] as const,
  trend: (branchId: string | null, from: string, to: string, bucket: string) =>
    [...expenseKeys.all, "trend", branchId ?? "all", from, to, bucket] as const,
  breakdown: (branchId: string | null, from: string, to: string, dimension: string) =>
    [...expenseKeys.all, "breakdown", branchId ?? "all", from, to, dimension] as const,
  budgetUtilization: (branchId: string | null) =>
    [...expenseKeys.all, "budget-utilization", branchId ?? "all"] as const,
  budgets: () => [...expenseKeys.all, "budgets"] as const,
  categories: (includeInactive: boolean) =>
    [...expenseKeys.all, "categories", includeInactive] as const,
  recurring: (branchId: string | null) =>
    [...expenseKeys.all, "recurring", branchId ?? "all"] as const,
};

const EXPENSE_SELECT = `*,
  category:expense_categories(name),
  branch:branches(name),
  creator:profiles!expenses_created_by_fkey(first_name, last_name),
  approver:profiles!expenses_approved_by_fkey(first_name, last_name)`;

/* ── Reads ───────────────────────────────────────────────────────────── */

export function useExpenses(
  filters: ExpenseFilters,
  page: number,
  pageSize: number
) {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: expenseKeys.list(branch?.id ?? null, filters, page, pageSize),
    queryFn: async () => {
      const from = (page - 1) * pageSize;
      let q = supabase
        .from("expenses")
        .select(EXPENSE_SELECT, { count: "exact" })
        .order("expense_date", { ascending: false })
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);

      if (branch) q = q.eq("branch_id", branch.id);
      if (filters.category_id && filters.category_id !== "all") {
        q = q.eq("category_id", filters.category_id);
      }
      if (filters.status && filters.status !== "all") {
        q = q.eq("status", filters.status);
      }
      if (filters.payment_method && filters.payment_method !== "all") {
        q = q.eq("payment_method", filters.payment_method);
      }
      if (filters.date_from) q = q.gte("expense_date", filters.date_from);
      if (filters.date_to) q = q.lte("expense_date", filters.date_to);
      if (filters.amount_min != null) q = q.gte("amount", filters.amount_min);
      if (filters.amount_max != null) q = q.lte("amount", filters.amount_max);
      if (filters.recurring_only) q = q.not("recurring_expense_id", "is", null);

      // Each word must match one of the fields (separate .or() calls are
      // AND-ed), so "cement kumasi" finds a cement purchase from a Kumasi
      // vendor — the whole phrase used to have to appear verbatim.
      const words = (filters.search ?? "")
        .replace(/[,()%\\*]/g, " ")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 5);
      for (const w of words) {
        q = q.or(
          `description.ilike.%${w}%,reference.ilike.%${w}%,vendor_name.ilike.%${w}%`
        );
      }

      const { data, error, count } = await q;
      if (error) throw new Error(friendlyErrorMessage(error));
      return { rows: (data ?? []) as unknown as ExpenseRow[], total: count ?? 0 };
    },
    // Keep the current page on screen while the next search loads, rather
    // than flashing to a spinner on every pause in typing.
    placeholderData: keepPreviousData,
  });
}

export function useExpenseSummary(from: string, to: string) {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: expenseKeys.summary(branch?.id ?? null, from, to),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("report_expense_summary", {
        p_branch_id: branch?.id ?? null,
        p_from: from,
        p_to: to,
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as ExpenseSummary;
    },
  });
}

export function useExpenseTrend(
  from: string,
  to: string,
  bucket: "day" | "week" | "month"
) {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: expenseKeys.trend(branch?.id ?? null, from, to, bucket),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("report_expense_trend", {
        p_branch_id: branch?.id ?? null,
        p_from: from,
        p_to: to,
        p_bucket: bucket,
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as ExpenseTrendPoint[];
    },
  });
}

export function useExpenseBreakdown(
  from: string,
  to: string,
  dimension: BreakdownDimension
) {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: expenseKeys.breakdown(branch?.id ?? null, from, to, dimension),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("report_expense_breakdown", {
        p_branch_id: branch?.id ?? null,
        p_from: from,
        p_to: to,
        p_dimension: dimension,
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as ExpenseBreakdownRow[];
    },
  });
}

export function useBudgetUtilization() {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: expenseKeys.budgetUtilization(branch?.id ?? null),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("report_budget_utilization", {
        p_branch_id: branch?.id ?? null,
      });
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as BudgetUtilizationRow[];
    },
  });
}

export function useExpenseBudgets() {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: expenseKeys.budgets(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expense_budgets")
        .select("*, category:expense_categories(name), branch:branches(name)")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as unknown as ExpenseBudgetRow[];
    },
  });
}

export function useExpenseCategories(includeInactive = false) {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: expenseKeys.categories(includeInactive),
    queryFn: async () => {
      let q = supabase
        .from("expense_categories")
        .select("*")
        .order("sort_order")
        .order("name");
      if (!includeInactive) q = q.eq("is_active", true);
      const { data, error } = await q;
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as ExpenseCategory[];
    },
  });
}

export function useRecurringExpenses() {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: expenseKeys.recurring(branch?.id ?? null),
    queryFn: async () => {
      let q = supabase
        .from("recurring_expenses")
        .select("*, category:expense_categories(name), branch:branches(name)")
        .order("next_due_date")
        .limit(200);
      if (branch) q = q.eq("branch_id", branch.id);
      const { data, error } = await q;
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as unknown as RecurringExpenseRow[];
    },
  });
}

/* ── Mutations ───────────────────────────────────────────────────────── */

function useExpenseMutation<TInput, TResult extends { ok: boolean }>(
  fn: (input: TInput) => Promise<TResult>
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: TInput) => {
      const result = await fn(input);
      if (!result.ok) {
        const { error } = result as unknown as { error?: string };
        throw new Error(error ?? "Something went wrong");
      }
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: expenseKeys.all });
    },
  });
}

export function useCreateExpense() {
  return useExpenseMutation((input: ExpenseInput) => createExpenseAction(input));
}

export function useUpdateExpense() {
  return useExpenseMutation((args: { id: string; input: ExpenseInput }) =>
    updateExpenseAction(args.id, args.input)
  );
}

export function useApproveExpense() {
  return useExpenseMutation((id: string) => approveExpenseAction(id));
}

export function useRejectExpense() {
  return useExpenseMutation((args: { id: string; reason: string }) =>
    rejectExpenseAction(args.id, args.reason)
  );
}

export function useCancelExpense() {
  return useExpenseMutation((args: { id: string; reason: string }) =>
    cancelExpenseAction(args.id, args.reason)
  );
}

export function useCreateExpenseCategory() {
  return useExpenseMutation(
    (input: { name: string; description?: string | null }) =>
      createExpenseCategoryAction(input)
  );
}

export function useUpdateExpenseCategory() {
  return useExpenseMutation(
    (args: {
      id: string;
      input: { name?: string; description?: string | null; is_active?: boolean };
    }) => updateExpenseCategoryAction(args.id, args.input)
  );
}

export function useDeleteExpenseCategory() {
  return useExpenseMutation((id: string) => deleteExpenseCategoryAction(id));
}

export function useSaveRecurringExpense() {
  return useExpenseMutation(
    (args: { id: string | null; input: RecurringExpenseInput }) =>
      saveRecurringExpenseAction(args.id, args.input)
  );
}

export function useDeleteRecurringExpense() {
  return useExpenseMutation((id: string) => deleteRecurringExpenseAction(id));
}

export function useRecordRecurringExpense() {
  return useExpenseMutation((id: string) => recordRecurringExpenseAction(id));
}

export function useSaveBudget() {
  return useExpenseMutation((args: { id: string | null; input: BudgetInput }) =>
    saveBudgetAction(args.id, args.input)
  );
}

export function useDeleteBudget() {
  return useExpenseMutation((id: string) => deleteBudgetAction(id));
}
