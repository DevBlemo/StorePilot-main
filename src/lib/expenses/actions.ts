"use server";

/**
 * Expense management server actions.
 *
 * Conventions (matches src/lib/sales/import/actions.ts):
 *  - Every action returns a discriminated `{ ok } | { ok: false; error }`
 *    result — expected failures never throw.
 *  - Permission gating happens here via loadGuardedSession(); RLS (00078)
 *    independently enforces org scope, creator attribution and the
 *    "can't self-approve" rule at the database level.
 *  - No revalidatePath: the dashboard reads through TanStack Query and
 *    invalidates client-side (see src/hooks/use-expenses.ts).
 *
 * Financial-record safety: there is no delete action for expenses at all —
 * records are cancelled with a reason and full audit attribution instead.
 */

import { createClient } from "@/lib/supabase/server";
import { loadGuardedSession } from "@/lib/auth/guard";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type {
  BudgetPeriodType,
  ExpenseStatus,
  PaymentMethod,
  RecurringFrequency,
} from "@/types/database";

/* ── Results ─────────────────────────────────────────────────────────── */

export type ExpenseActionResult =
  | { ok: true; id?: string; reference?: string; status?: ExpenseStatus }
  | { ok: false; error: string };

export type RecordRecurringResult =
  | { ok: true; expense_id: string; reference: string; status: ExpenseStatus; next_due_date: string }
  | { ok: false; error: string };

/* ── Inputs ──────────────────────────────────────────────────────────── */

export type ExpenseInput = {
  expense_date: string; // YYYY-MM-DD
  amount: number;
  category_id: string;
  description: string;
  payment_method: PaymentMethod;
  branch_id?: string | null;
  vendor_name?: string | null;
  receipt_path?: string | null;
  notes?: string | null;
};

export type RecurringExpenseInput = {
  name: string;
  amount: number;
  category_id: string;
  payment_method: PaymentMethod;
  frequency: RecurringFrequency;
  start_date: string;
  end_date?: string | null;
  branch_id?: string | null;
  vendor_name?: string | null;
  notes?: string | null;
  is_active?: boolean;
};

export type BudgetInput = {
  amount: number;
  period_type: BudgetPeriodType;
  branch_id?: string | null;
  category_id?: string | null;
  is_active?: boolean;
};

/* ── Expenses ────────────────────────────────────────────────────────── */

export async function createExpenseAction(
  input: ExpenseInput
): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expenses");
  if (!gate.ok) return gate;

  const invalid = validateExpenseInput(input);
  if (invalid) return { ok: false, error: invalid };

  const supabase = await createClient();

  const scope = await checkScope(supabase, input.category_id, input.branch_id);
  if (scope) return { ok: false, error: scope };

  const { data: reference, error: refError } = await supabase.rpc(
    "next_expense_reference"
  );
  if (refError || !reference) {
    return { ok: false, error: friendlyErrorMessage(refError) };
  }

  // Recorders with approval authority go straight to 'approved' — RLS
  // enforces the same rule, so a forged status can't slip through anyway.
  const status: ExpenseStatus = gate.canApprove ? "approved" : "pending";

  const row = (actor: string) => ({
      org_id: gate.orgId,
      branch_id: input.branch_id ?? null,
      category_id: input.category_id,
      reference,
      description: input.description.trim(),
      amount: input.amount,
      payment_method: input.payment_method,
      vendor_name: input.vendor_name?.trim() || null,
      expense_date: input.expense_date,
      receipt_path: input.receipt_path ?? null,
      notes: input.notes?.trim() || null,
      status,
      created_by: actor,
      approved_by: status === "approved" ? actor : null,
      approved_at: status === "approved" ? new Date().toISOString() : null,
    });

  let { data, error } = await supabase.from("expenses").insert(row(gate.actorId)).select("id").single();
  // Before migration 00101 the database only accepts the signed-in account
  // as the recorder, not a cashier punched in on its till. Record it under
  // the account rather than fail; 00101 lets it carry the cashier's name.
  if (error?.code === "42501" && gate.actorId !== gate.sessionUserId) {
    ({ data, error } = await supabase.from("expenses").insert(row(gate.sessionUserId)).select("id").single());
  }

  if (error || !data) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, id: data.id, reference, status };
}

export async function updateExpenseAction(
  expenseId: string,
  input: ExpenseInput
): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expenses");
  if (!gate.ok) return gate;

  const invalid = validateExpenseInput(input);
  if (invalid) return { ok: false, error: invalid };

  const supabase = await createClient();

  const { data: existing, error: fetchError } = await supabase
    .from("expenses")
    .select("id, status, created_by")
    .eq("id", expenseId)
    .single();
  if (fetchError || !existing) {
    return { ok: false, error: "Expense not found." };
  }

  if (existing.status === "cancelled") {
    return { ok: false, error: "Cancelled expenses can't be edited." };
  }
  if (!gate.canApprove) {
    if (existing.created_by !== gate.actorId) {
      return { ok: false, error: "You can only edit expenses you recorded." };
    }
    if (existing.status === "approved") {
      return {
        ok: false,
        error: "This expense has been approved — ask a manager to change it.",
      };
    }
  }

  const scope = await checkScope(supabase, input.category_id, input.branch_id);
  if (scope) return { ok: false, error: scope };

  // Editing a rejected expense resubmits it for approval; approvers keep the
  // row in its current state.
  const nextStatus: ExpenseStatus | undefined = !gate.canApprove
    ? "pending"
    : existing.status === "rejected"
      ? "pending"
      : undefined;

  const { error } = await supabase
    .from("expenses")
    .update({
      branch_id: input.branch_id ?? null,
      category_id: input.category_id,
      description: input.description.trim(),
      amount: input.amount,
      payment_method: input.payment_method,
      vendor_name: input.vendor_name?.trim() || null,
      expense_date: input.expense_date,
      receipt_path: input.receipt_path ?? null,
      notes: input.notes?.trim() || null,
      ...(nextStatus ? { status: nextStatus, rejection_reason: null } : {}),
    })
    .eq("id", expenseId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, id: expenseId };
}

export async function approveExpenseAction(
  expenseId: string
): Promise<ExpenseActionResult> {
  const gate = await authorise("approve_expenses");
  if (!gate.ok) return gate;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("expenses")
    .update({
      status: "approved",
      approved_by: gate.actorId,
      approved_at: new Date().toISOString(),
      rejection_reason: null,
    })
    .eq("id", expenseId)
    .eq("status", "pending")
    .select("id");

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  if (!data?.length) {
    return { ok: false, error: "This expense is no longer awaiting approval." };
  }
  return { ok: true, id: expenseId, status: "approved" };
}

export async function rejectExpenseAction(
  expenseId: string,
  reason: string
): Promise<ExpenseActionResult> {
  const gate = await authorise("approve_expenses");
  if (!gate.ok) return gate;
  if (!reason.trim()) {
    return { ok: false, error: "Please give a reason so the team knows what to fix." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("expenses")
    .update({
      status: "rejected",
      approved_by: gate.actorId,
      approved_at: new Date().toISOString(),
      rejection_reason: reason.trim(),
    })
    .eq("id", expenseId)
    .eq("status", "pending")
    .select("id");

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  if (!data?.length) {
    return { ok: false, error: "This expense is no longer awaiting approval." };
  }
  return { ok: true, id: expenseId, status: "rejected" };
}

export async function cancelExpenseAction(
  expenseId: string,
  reason: string
): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expenses");
  if (!gate.ok) return gate;

  const supabase = await createClient();

  const { data: existing, error: fetchError } = await supabase
    .from("expenses")
    .select("id, status, created_by")
    .eq("id", expenseId)
    .single();
  if (fetchError || !existing) return { ok: false, error: "Expense not found." };

  if (existing.status === "cancelled") {
    return { ok: false, error: "This expense is already cancelled." };
  }
  if (!gate.canApprove && existing.created_by !== gate.actorId) {
    return { ok: false, error: "You can only cancel expenses you recorded." };
  }

  const { error } = await supabase
    .from("expenses")
    .update({
      status: "cancelled",
      cancelled_by: gate.actorId,
      cancelled_at: new Date().toISOString(),
      cancel_reason: reason.trim() || null,
    })
    .eq("id", expenseId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, id: expenseId, status: "cancelled" };
}

/* ── Categories ──────────────────────────────────────────────────────── */

export async function createExpenseCategoryAction(input: {
  name: string;
  description?: string | null;
}): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expense_budgets");
  if (!gate.ok) return gate;

  const name = input.name.trim();
  if (!name) return { ok: false, error: "Give the category a name." };
  if (name.length > 80) return { ok: false, error: "Category name is too long." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("expense_categories")
    .insert({
      org_id: gate.orgId,
      name,
      description: input.description?.trim() || null,
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "A category with this name already exists. If you can't see it in your list, it's switched off on the Categories page." };
    }
    return { ok: false, error: friendlyErrorMessage(error) };
  }
  return { ok: true, id: data.id };
}

export async function updateExpenseCategoryAction(
  categoryId: string,
  input: { name?: string; description?: string | null; is_active?: boolean }
): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expense_budgets");
  if (!gate.ok) return gate;

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) return { ok: false, error: "Give the category a name." };
    patch.name = name;
  }
  if (input.description !== undefined) {
    patch.description = input.description?.trim() || null;
  }
  if (input.is_active !== undefined) patch.is_active = input.is_active;

  const supabase = await createClient();
  const { error } = await supabase
    .from("expense_categories")
    .update(patch)
    .eq("id", categoryId);

  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "A category with this name already exists." };
    }
    return { ok: false, error: friendlyErrorMessage(error) };
  }
  return { ok: true, id: categoryId };
}

export async function deleteExpenseCategoryAction(
  categoryId: string
): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expense_budgets");
  if (!gate.ok) return gate;

  const supabase = await createClient();
  const { error } = await supabase
    .from("expense_categories")
    .delete()
    .eq("id", categoryId)
    .eq("is_system", false);

  if (error) {
    // 23503 = FK restrict: the category has expenses attached.
    if (error.code === "23503") {
      return {
        ok: false,
        error:
          "This category has expenses recorded against it, so it can't be deleted. Deactivate it instead.",
      };
    }
    return { ok: false, error: friendlyErrorMessage(error) };
  }
  return { ok: true, id: categoryId };
}

/* ── Recurring expenses ──────────────────────────────────────────────── */

export async function saveRecurringExpenseAction(
  recurringId: string | null,
  input: RecurringExpenseInput
): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expenses");
  if (!gate.ok) return gate;

  const name = input.name.trim();
  if (!name) return { ok: false, error: "Give this recurring expense a name." };
  if (!(input.amount > 0)) return { ok: false, error: "Enter an amount above zero." };
  if (!input.category_id) return { ok: false, error: "Pick a category." };
  if (!input.start_date) return { ok: false, error: "Pick a start date." };
  if (input.end_date && input.end_date < input.start_date) {
    return { ok: false, error: "The end date can't be before the start date." };
  }

  const supabase = await createClient();

  const scope = await checkScope(supabase, input.category_id, input.branch_id);
  if (scope) return { ok: false, error: scope };

  const payload = {
    branch_id: input.branch_id ?? null,
    category_id: input.category_id,
    name,
    amount: input.amount,
    payment_method: input.payment_method,
    vendor_name: input.vendor_name?.trim() || null,
    frequency: input.frequency,
    start_date: input.start_date,
    end_date: input.end_date ?? null,
    notes: input.notes?.trim() || null,
    is_active: input.is_active ?? true,
  };

  if (recurringId) {
    const { error } = await supabase
      .from("recurring_expenses")
      .update(payload)
      .eq("id", recurringId);
    if (error) return { ok: false, error: friendlyErrorMessage(error) };
    return { ok: true, id: recurringId };
  }

  const { data, error } = await supabase
    .from("recurring_expenses")
    .insert({
      ...payload,
      org_id: gate.orgId,
      // First due date is the start date itself.
      next_due_date: input.start_date,
      created_by: gate.actorId,
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, id: data.id };
}

export async function deleteRecurringExpenseAction(
  recurringId: string
): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expenses");
  if (!gate.ok) return gate;

  // Safe to delete: expenses.recurring_expense_id is ON DELETE SET NULL, so
  // already-recorded expenses keep their history.
  const supabase = await createClient();
  const { error } = await supabase
    .from("recurring_expenses")
    .delete()
    .eq("id", recurringId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, id: recurringId };
}

export async function recordRecurringExpenseAction(
  recurringId: string
): Promise<RecordRecurringResult> {
  const gate = await authorise("manage_expenses");
  if (!gate.ok) return gate;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_recurring_expense", {
    p_recurring_id: recurringId,
  });

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return {
    ok: true,
    expense_id: data.expense_id,
    reference: data.reference,
    status: data.status,
    next_due_date: data.next_due_date,
  };
}

/* ── Budgets ─────────────────────────────────────────────────────────── */

export async function saveBudgetAction(
  budgetId: string | null,
  input: BudgetInput
): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expense_budgets");
  if (!gate.ok) return gate;

  if (!(input.amount > 0)) return { ok: false, error: "Enter an amount above zero." };

  const supabase = await createClient();

  if (input.category_id) {
    const scope = await checkScope(supabase, input.category_id, input.branch_id);
    if (scope) return { ok: false, error: scope };
  } else if (input.branch_id) {
    const scope = await checkScope(supabase, null, input.branch_id);
    if (scope) return { ok: false, error: scope };
  }

  const payload = {
    branch_id: input.branch_id ?? null,
    category_id: input.category_id ?? null,
    amount: input.amount,
    period_type: input.period_type,
    is_active: input.is_active ?? true,
  };

  if (budgetId) {
    const { error } = await supabase
      .from("expense_budgets")
      .update(payload)
      .eq("id", budgetId);
    if (error) {
      if (error.code === "23505") {
        return { ok: false, error: "A budget for this scope and period already exists." };
      }
      return { ok: false, error: friendlyErrorMessage(error) };
    }
    return { ok: true, id: budgetId };
  }

  const { data, error } = await supabase
    .from("expense_budgets")
    .insert({ ...payload, org_id: gate.orgId, created_by: gate.actorId })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "A budget for this scope and period already exists." };
    }
    return { ok: false, error: friendlyErrorMessage(error) };
  }
  return { ok: true, id: data.id };
}

export async function deleteBudgetAction(
  budgetId: string
): Promise<ExpenseActionResult> {
  const gate = await authorise("manage_expense_budgets");
  if (!gate.ok) return gate;

  const supabase = await createClient();
  const { error } = await supabase
    .from("expense_budgets")
    .delete()
    .eq("id", budgetId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, id: budgetId };
}

/* ── Shared helpers ──────────────────────────────────────────────────── */

type Gate =
  | { ok: true; orgId: string; actorId: string; sessionUserId: string; canApprove: boolean }
  | { ok: false; error: string };

async function authorise(perm: string): Promise<Gate> {
  const ctx = await loadGuardedSession();
  if (!ctx.user) return { ok: false, error: "Not authenticated" };
  if (
    !ctx.permissions.back_office_enabled ||
    !ctx.permissions.back_office.includes(perm)
  ) {
    return { ok: false, error: "You don't have permission to do that." };
  }
  // The person at the keyboard: a cashier punched in with their PIN on a
  // shared till, not the manager whose session the device runs under. A
  // cashier's own login is always themselves. Matches effective_user_id()
  // in the database (00101), which RLS checks created_by against.
  const sessionIsCashier = (ctx.user.role ?? "").toLowerCase() === "cashier";
  const actorId = sessionIsCashier ? ctx.user.id : ctx.effectiveUserId ?? ctx.user.id;
  return {
    ok: true,
    orgId: ctx.user.org_id,
    actorId,
    sessionUserId: ctx.user.id,
    canApprove: ctx.permissions.back_office.includes("approve_expenses"),
  };
}

function validateExpenseInput(input: ExpenseInput): string | null {
  if (!input.description?.trim()) return "Describe what the money was spent on.";
  if (input.description.trim().length > 300) return "Keep the description under 300 characters.";
  if (!(input.amount > 0)) return "Enter an amount above zero.";
  if (input.amount > 99_999_999) return "That amount looks too large.";
  if (!input.category_id) return "Pick a category.";
  if (!input.expense_date || !/^\d{4}-\d{2}-\d{2}$/.test(input.expense_date)) {
    return "Pick a valid date.";
  }
  return null;
}

/**
 * Belt-and-braces org checks (RLS already scopes reads): confirm the chosen
 * category/branch belong to the caller's org — defends against forged ids.
 */
async function checkScope(
  supabase: Awaited<ReturnType<typeof createClient>>,
  categoryId: string | null | undefined,
  branchId: string | null | undefined
): Promise<string | null> {
  if (categoryId) {
    const { data } = await supabase
      .from("expense_categories")
      .select("id")
      .eq("id", categoryId)
      .maybeSingle();
    if (!data) return "That category doesn't exist.";
  }
  if (branchId) {
    const { data } = await supabase
      .from("branches")
      .select("id")
      .eq("id", branchId)
      .maybeSingle();
    if (!data) return "That branch doesn't exist.";
  }
  return null;
}
