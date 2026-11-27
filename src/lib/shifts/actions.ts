"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { assertCanRefund } from "@/lib/auth/guard";
import type {
  CashMovementType,
  ShiftSummary,
} from "@/types/database";

export type ShiftActionResult =
  | { ok: true; shift_id?: string }
  | { ok: false; error: string };

async function callerOrgAndBranch() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, orgId: null as string | null, branchId: null as string | null };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id, branch_id")
    .eq("id", user.id)
    .maybeSingle();

  return {
    supabase,
    orgId: (profile?.org_id as string | undefined) ?? null,
    branchId: (profile?.branch_id as string | undefined) ?? null,
  };
}

/**
 * Opens a shift for the given cashier in the caller's org/branch.
 * If the cashier already has an open shift (closed_at IS NULL), returns
 * that one — no duplicate row. Idempotent so the pin pad can call it on
 * every successful verify without checking first.
 */
export async function openShiftAction(
  cashierId: string,
  branchId?: string | null
): Promise<ShiftActionResult> {
  if (!cashierId) return { ok: false, error: "Missing cashier id" };

  const { supabase, orgId, branchId: callerBranchId } = await callerOrgAndBranch();
  if (!orgId) return { ok: false, error: "Not authenticated" };

  // Validate the cashier belongs to this org.
  const { data: cashier } = await supabase
    .from("profiles")
    .select("org_id, branch_id, is_active")
    .eq("id", cashierId)
    .maybeSingle();
  if (!cashier || cashier.org_id !== orgId) {
    return { ok: false, error: "Invalid cashier" };
  }
  if (!cashier.is_active) {
    return { ok: false, error: "Cashier is deactivated" };
  }

  const useBranch =
    branchId ?? (cashier.branch_id as string | null) ?? callerBranchId;
  if (!useBranch) {
    return { ok: false, error: "No branch available for this shift" };
  }

  // If an open shift already exists, return it.
  const { data: existing } = await supabase
    .from("shifts")
    .select("id")
    .eq("cashier_id", cashierId)
    .is("closed_at", null)
    .order("opened_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    return { ok: true, shift_id: existing.id };
  }

  const { data, error } = await supabase
    .from("shifts")
    .insert({
      org_id: orgId,
      branch_id: useBranch,
      cashier_id: cashierId,
      opened_at: new Date().toISOString(),
      opening_cash: 0,
    })
    .select("id")
    .maybeSingle();

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, shift_id: data?.id };
}

/**
 * Closes the cashier's most recent open shift. Safe to call when no
 * open shift exists — returns ok: true silently. The pin pad's "Switch
 * User" button calls this without blocking the UI.
 */
export async function closeShiftAction(
  cashierId: string
): Promise<ShiftActionResult> {
  if (!cashierId) return { ok: false, error: "Missing cashier id" };

  const { supabase, orgId } = await callerOrgAndBranch();
  if (!orgId) return { ok: false, error: "Not authenticated" };

  const { data: open } = await supabase
    .from("shifts")
    .select("id, org_id")
    .eq("cashier_id", cashierId)
    .is("closed_at", null)
    .order("opened_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!open) return { ok: true };
  if (open.org_id !== orgId) return { ok: false, error: "Cross-tenant shift" };

  const { error } = await supabase
    .from("shifts")
    .update({ closed_at: new Date().toISOString() })
    .eq("id", open.id);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, shift_id: open.id };
}

/**
 * Open a shift with an explicit opening cash float. Calls the database RPC
 * which enforces no-duplicate-open and tenant-scoping.
 */
export async function openShiftWithFloatAction(input: {
  cashier_id: string;
  opening_cash: number;
  branch_id?: string | null;
  notes?: string | null;
}): Promise<ShiftActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("open_shift_with_float", {
    p_cashier_id: input.cashier_id,
    p_opening_cash: input.opening_cash,
    p_branch_id: input.branch_id ?? null,
    p_notes: input.notes ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { shift_id?: string };
  return { ok: true, shift_id: result?.shift_id };
}

/**
 * Close the cashier's open shift after they've counted the till.
 * Returns the full summary so the caller can show the variance to the cashier.
 */
export async function closeShiftWithCountAction(input: {
  shift_id: string;
  counted_cash: number;
  notes?: string | null;
}): Promise<
  | { ok: true; summary: ShiftSummary & { sales_cash: number; refund_cash: number } }
  | { ok: false; error: string }
> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("close_shift_with_count", {
    p_shift_id: input.shift_id,
    p_counted_cash: input.counted_cash,
    p_notes: input.notes ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return {
    ok: true,
    summary: data as ShiftSummary & {
      sales_cash: number;
      refund_cash: number;
    },
  };
}

/**
 * Add a non-sale cash movement (pay-in, pay-out, drop, refund) to the
 * cashier's open shift. RLS enforces that the caller owns the shift OR is
 * an org admin.
 */
export async function recordCashMovementAction(input: {
  shift_id: string;
  type: CashMovementType;
  amount: number;
  reason: string;
  notes?: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!input.reason.trim()) {
    return { ok: false, error: "A reason is required for cash movements" };
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { ok: false, error: "Amount must be greater than zero" };
  }
  // A manual cash refund is still a refund — same rule as refundOrder.
  if (input.type === "refund") {
    const guard = await assertCanRefund();
    if (!guard.ok) return guard;
  }

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const { data: shift, error: shiftErr } = await supabase
    .from("shifts")
    .select("id, org_id, branch_id, closed_at")
    .eq("id", input.shift_id)
    .single();
  if (shiftErr || !shift) return { ok: false, error: "Shift not found" };
  if (shift.closed_at) {
    return { ok: false, error: "Cannot add movements to a closed shift" };
  }

  const { data, error } = await supabase
    .from("cash_movements")
    .insert({
      org_id: shift.org_id,
      branch_id: shift.branch_id,
      shift_id: shift.id,
      type: input.type,
      amount: input.amount,
      reason: input.reason.trim(),
      notes: input.notes?.trim() || null,
      recorded_by: user.id,
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, id: data.id };
}

/**
 * Live drawer summary for an open or closed shift. Used by the close-shift
 * dialog to preview expected cash.
 */
export async function getShiftSummaryAction(
  shiftId: string
): Promise<{ ok: true; summary: ShiftSummary } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("shift_summary", {
    p_shift_id: shiftId,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, summary: data as ShiftSummary };
}
