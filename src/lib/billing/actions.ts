"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { assertPermission } from "@/lib/auth/guard";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * Customer-side billing actions.
 *
 * Permission gate
 *   manage_billing — present on owner/admin (and granted in 00012 seed
 *   and 00031 patch). Manager doesn't have this by default; non-admins
 *   can view the billing page but not change plans.
 *
 * Why these wrap RPCs instead of writing directly
 *   The tenant_* SQL functions (added in 00039) bake in role checks +
 *   audit/event emission. Going through them is the only path that
 *   keeps platform_audit (00044) and billing_events in sync with the
 *   real subscription state.
 */

export type BillingActionResult =
  | { ok: true; message?: string }
  | { ok: false; error: string };

// NOTE: There is deliberately NO customer-facing "change org plan" action.
// Self-serve plan changes must go through paid checkout (/checkout/<plan>),
// which activates the new plan only after HarpoonSMS verifies payment (see
// apply_paid_subscription). Manual, no-payment plan changes are reserved for
// platform admins via adminSetOrgPlanAction. The old tenant_change_org_plan
// RPC is also revoked from `authenticated` (migration 00072).

export async function setBranchPlanAction(
  branchId: string,
  planId: string,
  reason: string | null
): Promise<BillingActionResult> {
  const auth = await assertPermission("manage_billing");
  if (!auth.ok) return { ok: false, error: auth.error };

  if (!branchId || !planId) {
    return { ok: false, error: "Missing branch or plan id" };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("tenant_set_branch_plan", {
    p_branch_id: branchId,
    p_plan_id: planId,
    p_reason: reason ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/settings/billing");
  revalidatePath("/", "layout");
  return { ok: true, message: "Branch plan updated" };
}

export async function clearBranchPlanAction(
  branchId: string,
  reason: string | null
): Promise<BillingActionResult> {
  const auth = await assertPermission("manage_billing");
  if (!auth.ok) return { ok: false, error: auth.error };

  if (!branchId) return { ok: false, error: "Missing branch id" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("tenant_clear_branch_plan", {
    p_branch_id: branchId,
    p_reason: reason ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/settings/billing");
  revalidatePath("/", "layout");
  return { ok: true, message: "Branch returned to org plan" };
}
