"use server";

import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/admin/service-client";
import { getSessionContext } from "@/lib/auth/session";
import { findPublicPlanByCode } from "./public-plans";
import { getGateway, defaultGatewayName, siteUrl, webhookUrl } from "./gateway";
import type { PaymentMethodInfo } from "./gateway/types";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { BillingCycle, PaymentAttempt } from "@/types/database";

/**
 * Server actions that drive the HarpoonSMS subscription checkout.
 *
 *   startSubscriptionCheckout
 *     1. Resolve the plan + price for the selected billing cycle.
 *     2. Generate a merchant reference (uuid) — Harpoon's client_reference.
 *     3. gateway.initSession → HPN code + hosted checkout_url.
 *     4. Record a payment_attempts row via record_payment_attempt RPC.
 *     5. Return the HPN code, checkout URL and MoMo instructions to the UI.
 *
 *   syncCheckoutStatus
 *     Instant confirmation for the in-app poller — re-reads the transaction
 *     from Harpoon and provisions the subscription itself (service role,
 *     idempotent) rather than waiting on the webhook. The webhook remains a
 *     backstop for the case where the customer closes the tab.
 */

export type StartCheckoutInput = {
  planCode: string;
  cycle: BillingCycle;
  /** Payer's Mobile Money phone number. */
  phone: string;
};

export type StartCheckoutResult =
  | {
      ok: true;
      reference: string;
      hpnCode: string;
      checkoutUrl: string;
      amountCents: number;
      currency: string;
      expiresAt?: string;
      paymentMethods: PaymentMethodInfo[];
    }
  | { ok: false; error: string };

export async function startSubscriptionCheckout(
  input: StartCheckoutInput
): Promise<StartCheckoutResult> {
  if (input.cycle !== "monthly" && input.cycle !== "yearly") {
    return { ok: false, error: "Invalid billing cycle" };
  }

  const phone = (input.phone ?? "").trim();
  if (!/^\+?\d[\d\s-]{7,}$/.test(phone)) {
    return { ok: false, error: "Enter a valid Mobile Money phone number." };
  }

  const session = await getSessionContext();
  if (!session.user || !session.organisation) {
    return { ok: false, error: "Not authenticated" };
  }

  const supabase = await createClient();

  const plan = await findPublicPlanByCode(input.planCode);
  if (!plan) {
    return { ok: false, error: `Plan "${input.planCode}" not found` };
  }
  const amountCents =
    input.cycle === "yearly" ? plan.yearlyPriceCents : plan.monthlyPriceCents;
  if (amountCents == null || amountCents <= 0) {
    return {
      ok: false,
      error:
        amountCents === 0
          ? "This plan is free, no checkout needed."
          : "This plan doesn't have a published price yet. Please contact sales.",
    };
  }

  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  const customerEmail = authUser?.email;
  if (!customerEmail) {
    return { ok: false, error: "Account email not found" };
  }

  const customerName =
    [session.user.first_name, session.user.last_name]
      .filter(Boolean)
      .join(" ")
      .trim() || session.organisation.name;

  const gateway = getGateway();
  const merchantReference = `sp_${randomUUID()}`;
  // Use `ref` (not `reference`) so it doesn't collide with the `reference`
  // (HPN code) query param Harpoon appends to the hosted redirect_url.
  const callbackUrl = `${siteUrl()}/checkout/${plan.code}/verify?ref=${encodeURIComponent(merchantReference)}`;

  const result = await gateway.initSession({
    merchantReference,
    amountCents,
    currency: plan.currency,
    customerEmail,
    customerName,
    customerPhone: phone,
    description: `StorePilot ${plan.label} ${input.cycle} subscription`,
    callbackUrl,
    webhookUrl: webhookUrl(gateway.name),
    metadata: {
      plan_code: plan.code,
      plan_id: plan.id,
      org_id: session.organisation.id,
      billing_cycle: input.cycle,
    },
  });

  if (!result.ok) return { ok: false, error: result.error };

  // Record the attempt AFTER a successful init so we don't litter the table
  // with abandoned rows when the gateway errors.
  const { error: rpcError } = await supabase.rpc("record_payment_attempt", {
    p_plan_id: plan.id,
    p_billing_cycle: input.cycle,
    p_currency: plan.currency,
    p_amount_cents: amountCents,
    p_provider: gateway.name,
    p_provider_reference: merchantReference,
  });
  if (rpcError) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        rpcError,
        "We couldn't start your subscription. Please try again."
      ),
    };
  }

  const paymentMethods = await gateway.getPaymentMethods().catch(() => []);

  return {
    ok: true,
    reference: merchantReference,
    hpnCode: result.hpnCode,
    checkoutUrl: result.redirectUrl,
    amountCents,
    currency: plan.currency,
    expiresAt: result.expiresAt,
    paymentMethods,
  };
}

export type SyncStatusResult = {
  status: "succeeded" | "failed" | "pending" | "not_found";
  reason?: string;
};

/**
 * Re-reads the transaction from the gateway and, on a verified success,
 * provisions the subscription itself (service role, idempotent). Verifies the
 * attempt belongs to the caller's org via RLS before doing anything.
 */
export async function syncCheckoutStatus(reference: string): Promise<SyncStatusResult> {
  const supabase = await createClient();

  const { data: attempt } = await supabase
    .from("payment_attempts")
    .select("status, provider, currency")
    .eq("provider", defaultGatewayName())
    .eq("provider_reference", reference)
    .maybeSingle();

  if (!attempt) return { status: "not_found" };
  if (attempt.status === "succeeded") return { status: "succeeded" };
  if (attempt.status === "failed") return { status: "failed" };

  const gateway = getGateway(attempt.provider as string);
  const snap = await gateway.getTransactionByClientRef(reference);
  if (!snap.found) return { status: "pending" };

  const service = createServiceRoleClient();

  if (snap.status === "succeeded") {
    const { error } = await service.rpc("apply_paid_subscription", {
      p_provider: gateway.name,
      p_provider_reference: reference,
      p_amount_cents: snap.amountCents ?? 0,
      p_currency: snap.currency ?? attempt.currency ?? "GHS",
      p_paid_at: (snap.paidAt ?? new Date()).toISOString(),
      p_provider_payload: snap.raw,
    });
    if (error) return { status: "pending", reason: friendlyErrorMessage(error) };
    return { status: "succeeded" };
  }

  if (snap.status === "underpaid") {
    await service.rpc("mark_payment_attempt_failed", {
      p_provider: gateway.name,
      p_provider_reference: reference,
      p_provider_payload: snap.raw,
    });
    return { status: "failed", reason: "underpaid" };
  }

  if (snap.status === "failed" || snap.status === "canceled") {
    await service.rpc("mark_payment_attempt_failed", {
      p_provider: gateway.name,
      p_provider_reference: reference,
      p_provider_payload: snap.raw,
    });
    return { status: "failed", reason: snap.rawStatus };
  }

  return { status: "pending" };
}

/**
 * Polls a payment_attempts row by provider_reference. Returns null when the
 * row isn't visible to the caller (other org) or doesn't exist.
 */
export async function getPaymentAttemptStatus(
  reference: string
): Promise<{
  status: PaymentAttempt["status"];
  planCode: string;
  provider: string;
} | null> {
  const supabase = await createClient();

  const { data: attempt } = await supabase
    .from("payment_attempts")
    .select("status, plan_id, provider")
    .eq("provider", defaultGatewayName())
    .eq("provider_reference", reference)
    .maybeSingle();

  if (!attempt) return null;

  const { data: plan } = await supabase
    .from("plans")
    .select("code")
    .eq("id", attempt.plan_id)
    .maybeSingle();

  return {
    status: attempt.status as PaymentAttempt["status"],
    planCode: plan?.code ?? "",
    provider: attempt.provider as string,
  };
}
