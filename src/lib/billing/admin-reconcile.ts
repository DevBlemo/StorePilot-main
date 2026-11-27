"use server";

import { requirePlatformAdmin } from "@/lib/admin/guard";
import { createServiceRoleClient } from "@/lib/admin/service-client";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { getGateway } from "./gateway";

/**
 * Super-admin manual reconciliation.
 *
 * When a customer paid but the auto-match missed it (wrong reference, unusual
 * number), an operator takes the telco transaction id from the customer's MoMo
 * confirmation and matches it here. On a verified match we provision the
 * subscription exactly as the webhook would.
 *
 * Platform-admin only — Harpoon's docs mark reconcile/list as operator tools,
 * not customer-facing.
 */
export type ReconcileActionResult =
  | { ok: true; newStatus: string; activated: boolean }
  | { ok: false; error: string; code?: string };

export async function reconcileSubscriptionPayment(input: {
  /** Our client_reference (payment_attempts.provider_reference, sp_…). */
  reference: string;
  /** Telco transaction id from the customer's MoMo confirmation. */
  transactionId: string;
  /** Optional strict amount check, in minor units. */
  amountCents?: number;
  notes?: string;
}): Promise<ReconcileActionResult> {
  await requirePlatformAdmin();

  const reference = input.reference?.trim();
  const transactionId = input.transactionId?.trim();
  if (!reference || !transactionId) {
    return { ok: false, error: "Reference and transaction id are required." };
  }

  const gateway = getGateway();

  // Resolve Harpoon's own transaction reference from our client_reference.
  const snap = await gateway.getTransactionByClientRef(reference);
  if (!snap.found || !snap.gatewayReference) {
    return { ok: false, error: "No transaction found for that reference." };
  }

  const result = await gateway.reconcile({
    reference: snap.gatewayReference,
    transactionId,
    amountCents: input.amountCents,
    notes: input.notes,
  });

  if (!result.ok) {
    return { ok: false, error: result.error, code: result.code };
  }

  // Reconcile succeeded → re-read authoritatively and provision if verified.
  const verified = await gateway.getTransactionByClientRef(reference);
  let activated = false;
  if (verified.status === "succeeded") {
    const service = createServiceRoleClient();
    const { error } = await service.rpc("apply_paid_subscription", {
      p_provider: gateway.name,
      p_provider_reference: reference,
      p_amount_cents: verified.amountCents ?? result.matchedAmountCents ?? 0,
      p_currency: verified.currency ?? "GHS",
      p_paid_at: (verified.paidAt ?? new Date()).toISOString(),
      p_provider_payload: verified.raw,
    });
    if (error) {
      return {
        ok: false,
        error: friendlyErrorMessage(
          error,
          "The payment matched but we couldn't activate the subscription. Please try again."
        ),
      };
    }
    activated = true;
  }

  return { ok: true, newStatus: result.newStatus, activated };
}
