"use server";

/**
 * Platform-admin reads of tenant expense evidence.
 *
 * Not a withAdminWrite action: nothing here mutates tenant data. What it does
 * do is mint a signed URL for a private receipt, which is a disclosure — so it
 * repeats the same authority checks a write would, and records the access in
 * platform_audit. A receipt URL outlives the request that created it, so
 * "who looked at this and why" has to be answerable afterwards.
 *
 * The storage policy added in 00079 independently requires an active support
 * session; these checks are for a useful error message rather than security.
 */

import { requirePlatformAdmin } from "@/lib/admin/guard";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

const RECEIPT_URL_TTL_SECONDS = 5 * 60;

export type AdminReceiptResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

export async function adminExpenseReceiptUrlAction(
  expenseId: string
): Promise<AdminReceiptResult> {
  const { supabase, admin } = await requirePlatformAdmin();

  const { data: expense, error } = await supabase
    .from("expenses")
    .select("id, org_id, reference, receipt_path")
    .eq("id", expenseId)
    .maybeSingle();

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  if (!expense) return { ok: false, error: "That expense no longer exists." };
  if (!expense.receipt_path) {
    return { ok: false, error: "This expense has no receipt attached." };
  }

  const session = await loadActiveSupportSession();
  if (session?.target_org_id !== expense.org_id) {
    return {
      ok: false,
      error:
        "Open a support session for this organisation before viewing receipts.",
    };
  }

  const { data: signed, error: signError } = await supabase.storage
    .from("receipts")
    .createSignedUrl(expense.receipt_path, RECEIPT_URL_TTL_SECONDS);

  if (signError || !signed?.signedUrl) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        signError,
        "Couldn't open that receipt. Please try again."
      ),
    };
  }

  // Best-effort: a failed audit write must not deny support staff the
  // evidence they need, but it should be visible in the logs.
  const { error: auditError } = await supabase.rpc("record_platform_audit", {
    p_entity_type: "expense",
    p_entity_id: expense.id,
    p_action: "receipt_viewed",
    p_org_id: expense.org_id,
    p_branch_id: null,
    p_before: null,
    p_after: null,
    p_reason: null,
    p_metadata: {
      reference: expense.reference,
      by_admin: admin.userId,
      ttl_seconds: RECEIPT_URL_TTL_SECONDS,
    },
  });
  if (auditError) {
    console.error("[adminExpenseReceiptUrl] audit failed:", auditError);
  }

  return { ok: true, url: signed.signedUrl };
}
