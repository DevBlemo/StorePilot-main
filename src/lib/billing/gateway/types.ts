/**
 * Payment-gateway abstraction for subscription checkouts.
 *
 * The application code talks to this interface; the concrete HarpoonSMS
 * adapter lives in harpoon.ts. Other providers can be added later behind the
 * same surface.
 *
 * Lifecycle a gateway implements:
 *
 *   initSession  — turn an amount + our merchant reference into a hosted
 *                  checkout URL + an HPN code (the reference the customer
 *                  types when paying by Mobile Money). Called from the
 *                  checkout server action. `merchantReference` is the
 *                  payment_attempts.provider_reference we store, and we pass
 *                  it to Harpoon as `client_reference` so every later lookup
 *                  (webhook, poll, reconcile) keys off the same value.
 *
 *   parseWebhook — decode a webhook delivery into a normalised event. It does
 *                  NOT establish trust on its own: the webhook route re-fetches
 *                  the transaction from Harpoon with our secret key before
 *                  provisioning anything (Harpoon's own recommendation — a
 *                  webhook body can be spoofed, a signed API read cannot).
 *
 *   getTransactionBy* — authoritative status read, used by the webhook route
 *                  and the in-app poller to confirm a payment.
 *
 *   reconcile    — super-admin manual match by telco transaction id, for when
 *                  a customer paid but the auto-match missed it.
 */

export type InitSessionInput = {
  /** Our merchant-side reference — becomes Harpoon's `client_reference`. */
  merchantReference: string;
  amountCents: number;
  currency: string;
  customerEmail: string;
  customerName?: string;
  /** Payer's Mobile Money number — required by Harpoon to initialise. */
  customerPhone: string;
  description?: string;
  /** Browser-facing return URL after hosted checkout (success or fail). */
  callbackUrl: string;
  /** Server-to-server webhook URL. Secret keys may override the default. */
  webhookUrl?: string;
  /** Passed through to Harpoon as `meta` (planCode, orgId, cycle, …). */
  metadata?: Record<string, unknown>;
};

export type InitSessionResult =
  | {
      ok: true;
      /** Harpoon-hosted checkout page — the "pay on Harpoon" fallback. */
      redirectUrl: string;
      /** Harpoon's stable transaction id (hpn_trx_…). */
      gatewayReference: string;
      /** Short code the customer types as the MoMo reference (e.g. K7M3F6). */
      hpnCode: string;
      /** ISO timestamp the payment request expires. */
      expiresAt?: string;
    }
  | { ok: false; error: string };

/**
 * Provider-agnostic status. Harpoon's raw statuses map as:
 *   CREATED / PENDING / PROCESSING            → "pending"
 *   SUCCESS / OVERPAID                        → "succeeded"
 *   PARTIAL                                   → "underpaid"
 *   FAILED / EXPIRED                          → "failed"
 *   CANCELLED                                 → "canceled"
 *   REFUNDED                                  → "refunded"
 *   MANUAL_REVIEW                             → "review"
 */
export type NormalizedTxStatus =
  | "pending"
  | "succeeded"
  | "underpaid"
  | "failed"
  | "canceled"
  | "refunded"
  | "review"
  | "unknown";

export type TransactionSnapshot = {
  found: boolean;
  status: NormalizedTxStatus;
  /** Raw Harpoon status string, for logging/debugging. */
  rawStatus: string;
  gatewayReference?: string;
  clientReference?: string;
  /** Actual amount received, in minor units (pesewas). */
  amountCents?: number;
  currency?: string;
  paidAt?: Date | null;
  raw: Record<string, unknown>;
};

export type WebhookEvent =
  | {
      kind: "payment.succeeded";
      /** Our client_reference — the payment_attempts.provider_reference. */
      providerReference?: string;
      /** Harpoon transaction id, when the client_reference is absent. */
      gatewayReference?: string;
      rawStatus: string;
      rawPayload: Record<string, unknown>;
    }
  | {
      kind: "payment.failed";
      providerReference?: string;
      gatewayReference?: string;
      reason: string;
      rawPayload: Record<string, unknown>;
    }
  | {
      kind: "payment.refunded";
      providerReference?: string;
      gatewayReference?: string;
      rawPayload: Record<string, unknown>;
    }
  | { kind: "ignored"; reason: string };

export type ParseWebhookInput = {
  rawBody: string;
  headers: Headers;
};

export type ReconcileInput = {
  /** Harpoon transaction reference (hpn_trx_…). */
  reference: string;
  /** Telco transaction id from the customer's MoMo confirmation. */
  transactionId: string;
  /** Optional strict amount check (minor units). */
  amountCents?: number;
  notes?: string;
};

export type ReconcileResult =
  | { ok: true; newStatus: string; matchedAmountCents?: number; raw: unknown }
  | { ok: false; code?: string; error: string; raw?: unknown };

/** A merchant MoMo number + how to pay it, for the in-app instructions. */
export type PaymentMethodInfo = {
  provider: string;
  providerName: string;
  phoneNumber: string;
  accountName?: string;
  shortCode?: string;
  merchantCode?: string | null;
  /** Steps with {phone}/{amount}/{hpn_code} placeholders left intact. */
  instructions: string[];
};

export interface PaymentGateway {
  /** Stable provider name — the `provider` column in payment_attempts. */
  readonly name: string;
  initSession(input: InitSessionInput): Promise<InitSessionResult>;
  parseWebhook(input: ParseWebhookInput): Promise<WebhookEvent>;
  /** Authoritative status read by our `client_reference`. */
  getTransactionByClientRef(clientRef: string): Promise<TransactionSnapshot>;
  /** Authoritative status read by Harpoon's transaction reference. */
  getTransactionByReference(reference: string): Promise<TransactionSnapshot>;
  /** Merchant MoMo numbers + pay instructions, for the in-app checkout. */
  getPaymentMethods(): Promise<PaymentMethodInfo[]>;
  /** Super-admin manual reconciliation by telco transaction id. */
  reconcile(input: ReconcileInput): Promise<ReconcileResult>;
}
