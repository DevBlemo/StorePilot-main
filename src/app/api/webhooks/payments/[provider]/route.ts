import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceRoleClient } from "@/lib/admin/service-client";
import { getGateway } from "@/lib/billing/gateway";
import type { PaymentGateway, TransactionSnapshot } from "@/lib/billing/gateway/types";

/**
 * Payment-gateway webhook entrypoint.
 *
 * URL: POST /api/webhooks/payments/[provider]   (e.g. /api/webhooks/payments/harpoon)
 *
 * Trust model — we NEVER provision from the webhook body. The body only tells
 * us "a transaction changed, go look". We then re-read the transaction from
 * the gateway with our secret key (the authoritative source) and act on THAT:
 *
 *   1. Resolve the provider adapter from the URL segment.
 *   2. parseWebhook → normalised event + the client_reference (our
 *      payment_attempts.provider_reference).
 *   3. Re-fetch the transaction from the gateway by client_reference.
 *   4. succeeded  → apply_paid_subscription (service-role, idempotent).
 *      underpaid  → mark the attempt failed, do NOT activate (subscriptions
 *                   require full payment).
 *      failed /
 *      canceled   → mark the attempt failed so the poller stops waiting.
 *      refunded   → logged; entitlement teardown is handled by the admin.
 *   5. Always 200 once we've handled it — a non-2xx makes Harpoon retry.
 */
export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ provider: string }> }
) {
  const { provider } = await ctx.params;

  let gateway: PaymentGateway;
  try {
    gateway = getGateway(provider);
  } catch {
    return NextResponse.json({ error: "Unknown provider" }, { status: 404 });
  }

  const rawBody = await request.text();
  const event = await gateway.parseWebhook({ rawBody, headers: request.headers });

  if (event.kind === "ignored") {
    return NextResponse.json({ ignored: event.reason });
  }

  // Resolve our client_reference. Prefer the one in the payload; otherwise
  // read it off the transaction by the gateway's own reference.
  let clientRef = event.providerReference;
  if (!clientRef && event.gatewayReference) {
    const byRef = await gateway.getTransactionByReference(event.gatewayReference);
    clientRef = byRef.clientReference;
  }
  if (!clientRef) {
    console.error("[webhook] no client_reference resolvable", { provider, event });
    return NextResponse.json({ ignored: "no client reference" });
  }

  const service = createServiceRoleClient();

  if (event.kind === "payment.refunded") {
    console.warn("[webhook] refund received", { provider, clientRef });
    await service.rpc("mark_payment_attempt_failed", {
      p_provider: gateway.name,
      p_provider_reference: clientRef,
      p_provider_payload: event.rawPayload,
    });
    return NextResponse.json({ ok: true, handled: "refunded" });
  }

  if (event.kind === "payment.failed") {
    await service.rpc("mark_payment_attempt_failed", {
      p_provider: gateway.name,
      p_provider_reference: clientRef,
      p_provider_payload: event.rawPayload,
    });
    return NextResponse.json({ ok: true, handled: "failed" });
  }

  // event.kind === "payment.succeeded" — re-verify with the gateway before
  // touching the subscription.
  const snap: TransactionSnapshot = await gateway.getTransactionByClientRef(clientRef);

  if (!snap.found) {
    console.error("[webhook] transaction not found on re-fetch", { provider, clientRef });
    return NextResponse.json({ ignored: "transaction not found" });
  }

  if (snap.status === "succeeded") {
    const { error } = await service.rpc("apply_paid_subscription", {
      p_provider: gateway.name,
      p_provider_reference: clientRef,
      p_amount_cents: snap.amountCents ?? 0,
      p_currency: snap.currency ?? "GHS",
      p_paid_at: (snap.paidAt ?? new Date()).toISOString(),
      p_provider_payload: snap.raw,
    });
    if (error) {
      // Retryable: usually a race with the checkout server action that
      // writes the payment_attempts row. Non-2xx makes Harpoon retry.
      console.error("[webhook] apply_paid_subscription failed", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, handled: "succeeded" });
  }

  if (snap.status === "underpaid") {
    console.warn("[webhook] underpaid — not activating", { provider, clientRef });
    await service.rpc("mark_payment_attempt_failed", {
      p_provider: gateway.name,
      p_provider_reference: clientRef,
      p_provider_payload: snap.raw,
    });
    return NextResponse.json({ ok: true, handled: "underpaid" });
  }

  // pending / review / anything else — acknowledge and wait for the next
  // delivery (or the in-app poller) to reach a terminal state.
  return NextResponse.json({ ok: true, handled: snap.status });
}
