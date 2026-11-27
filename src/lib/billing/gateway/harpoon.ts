import "server-only";
import type {
  PaymentGateway,
  InitSessionInput,
  InitSessionResult,
  ParseWebhookInput,
  WebhookEvent,
  TransactionSnapshot,
  NormalizedTxStatus,
  ReconcileInput,
  ReconcileResult,
  PaymentMethodInfo,
} from "./types";

/**
 * HarpoonSMS payment gateway adapter.
 *
 * Harpoon collects Mobile Money payments in Ghana. We initialise a payment
 * request and receive an HPN code; the customer pays our MoMo number using
 * that code as the reference; Harpoon verifies the payment and both fires a
 * webhook AND exposes the verified transaction over the API.
 *
 * Trust model: we NEVER provision a subscription from a webhook body alone.
 * The webhook only tells us "go look" — the webhook route then re-reads the
 * transaction from Harpoon with our secret key (getTransactionByClientRef),
 * and only a SUCCESS/OVERPAID read provisions the plan. This is Harpoon's
 * documented recommendation and makes the exact webhook-signature scheme
 * non-load-bearing.
 *
 * Required environment variables:
 *   HARPOON_API_URL        base URL, e.g. https://api.harpoonsms.com
 *   HARPOON_SECRET_KEY     secret API key (hpn_{env}_sk_…), server-side only
 *   HARPOON_WEBHOOK_SECRET optional — used for advisory signature logging
 */
export class HarpoonGateway implements PaymentGateway {
  readonly name = "harpoon";

  private cfg(): { apiUrl?: string; secretKey?: string } {
    return {
      apiUrl: process.env.HARPOON_API_URL,
      secretKey: process.env.HARPOON_SECRET_KEY,
    };
  }

  /** Build a fully-qualified /v1 endpoint from the configured base URL. */
  private endpoint(path: string, apiUrl: string): string {
    let base = apiUrl.replace(/\/+$/, "");
    if (!/\/v1$/.test(base)) base = `${base}/v1`;
    return `${base}${path.startsWith("/") ? path : `/${path}`}`;
  }

  private authHeaders(secretKey: string): HeadersInit {
    return {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    };
  }

  async initSession(input: InitSessionInput): Promise<InitSessionResult> {
    const { apiUrl, secretKey } = this.cfg();
    if (!apiUrl || !secretKey) {
      return {
        ok: false,
        error:
          "HarpoonSMS is not configured. Set HARPOON_API_URL and HARPOON_SECRET_KEY to enable subscription checkout.",
      };
    }

    // Harpoon expects a decimal string amount ("250.00"), not minor units.
    const amount = (input.amountCents / 100).toFixed(2);

    const body: Record<string, unknown> = {
      amount,
      phone_number: input.customerPhone,
      currency: input.currency,
      customer_name: input.customerName,
      description: input.description,
      client_reference: input.merchantReference,
      redirect_url: input.callbackUrl,
      meta: input.metadata ?? {},
    };
    // Only secret keys may override the webhook target.
    if (input.webhookUrl) body.webhook_url = input.webhookUrl;

    try {
      const res = await fetch(this.endpoint("/transactions/initialize", apiUrl), {
        method: "POST",
        headers: {
          ...this.authHeaders(secretKey),
          // Dedupe within Harpoon's 24h window if the user double-submits.
          "Idempotency-Key": input.merchantReference,
        },
        body: JSON.stringify(body),
        cache: "no-store",
      });

      const json = (await res.json().catch(() => null)) as HarpoonEnvelope<HarpoonTxData> | null;

      if (!res.ok || !json?.success || !json.data) {
        const code = json?.error?.code;
        const rawMsg =
          json?.error?.message || json?.message || `HTTP ${res.status}`;
        // Log the real reason for operators — never leak Harpoon's
        // account-level wording ("…not enabled on your plan") to a customer,
        // who would read "your plan" as their StorePilot plan.
        console.error("[harpoon] initialize failed", {
          status: res.status,
          code,
          module: json?.error?.module,
          message: rawMsg,
        });
        // 401/403 and module/scope errors are account-configuration problems
        // the customer can't act on. Show a neutral message instead.
        const configProblem =
          res.status === 401 ||
          res.status === 403 ||
          code === "MODULE_NOT_ENABLED" ||
          code === "UNAUTHORIZED" ||
          code === "FORBIDDEN";
        return {
          ok: false,
          error: configProblem
            ? "Mobile Money payments are temporarily unavailable. Please try again shortly or contact support."
            : `We couldn't start your payment (${rawMsg}). Please try again.`,
        };
      }

      const data = json.data;
      if (!data.checkout_url || !data.hpn_code || !data.reference) {
        console.error("[harpoon] initialize returned an incomplete response", data);
        return {
          ok: false,
          error: "We couldn't start your payment right now. Please try again.",
        };
      }

      return {
        ok: true,
        redirectUrl: data.checkout_url,
        gatewayReference: data.reference,
        hpnCode: data.hpn_code,
        expiresAt: data.expires_at,
      };
    } catch (err) {
      console.error("[harpoon] initialize threw", err);
      return {
        ok: false,
        error: "We couldn't reach the payment service. Please try again.",
      };
    }
  }

  async parseWebhook(input: ParseWebhookInput): Promise<WebhookEvent> {
    let payload: HarpoonWebhookPayload;
    try {
      payload = JSON.parse(input.rawBody) as HarpoonWebhookPayload;
    } catch {
      return { kind: "ignored", reason: "invalid json body" };
    }

    const event = payload?.event ?? payload?.type ?? "";
    const data = payload?.data ?? {};
    const clientReference =
      data.client_reference ??
      (typeof data.meta?.client_reference === "string"
        ? data.meta.client_reference
        : undefined);
    const gatewayReference = data.reference ?? payload?.reference;

    switch (event) {
      case "transaction.completed":
        return {
          kind: "payment.succeeded",
          providerReference: clientReference,
          gatewayReference,
          rawStatus: String(data.status ?? "SUCCESS"),
          rawPayload: payload as unknown as Record<string, unknown>,
        };
      case "transaction.failed":
      case "transaction.expired":
      case "transaction.cancelled":
        return {
          kind: "payment.failed",
          providerReference: clientReference,
          gatewayReference,
          reason: event,
          rawPayload: payload as unknown as Record<string, unknown>,
        };
      case "transaction.refunded":
        return {
          kind: "payment.refunded",
          providerReference: clientReference,
          gatewayReference,
          rawPayload: payload as unknown as Record<string, unknown>,
        };
      default:
        // transaction.disputed / transaction.resolved / anything else.
        return { kind: "ignored", reason: `unhandled event: ${event || "(none)"}` };
    }
  }

  async getTransactionByClientRef(clientRef: string): Promise<TransactionSnapshot> {
    return this.fetchTransaction(
      `/transactions/by-client-ref/${encodeURIComponent(clientRef)}`
    );
  }

  async getTransactionByReference(reference: string): Promise<TransactionSnapshot> {
    return this.fetchTransaction(
      `/transactions/${encodeURIComponent(reference)}`
    );
  }

  private async fetchTransaction(path: string): Promise<TransactionSnapshot> {
    const { apiUrl, secretKey } = this.cfg();
    if (!apiUrl || !secretKey) {
      return { found: false, status: "unknown", rawStatus: "", raw: {} };
    }
    try {
      const res = await fetch(this.endpoint(path, apiUrl), {
        method: "GET",
        headers: this.authHeaders(secretKey),
        cache: "no-store",
      });
      if (res.status === 404) {
        return { found: false, status: "unknown", rawStatus: "", raw: {} };
      }
      const json = (await res.json().catch(() => null)) as HarpoonEnvelope<HarpoonTxData> | null;
      if (!res.ok || !json?.success || !json.data) {
        return { found: false, status: "unknown", rawStatus: "", raw: (json ?? {}) as Record<string, unknown> };
      }
      const d = json.data;
      const rawStatus = String(d.status ?? "");
      // Actual amount received: prefer actual_amount, fall back to amount.
      const actual = d.actual_amount ?? d.amount;
      const amountCents =
        actual != null ? Math.round(Number(actual) * 100) : undefined;
      const completedAt =
        d.completed_at ?? d.timeline?.completed_at ?? d.telco?.timestamp;
      return {
        found: true,
        status: normalizeStatus(rawStatus),
        rawStatus,
        gatewayReference: d.reference,
        clientReference: d.client_reference,
        amountCents,
        currency: d.currency,
        paidAt: completedAt ? new Date(completedAt) : null,
        raw: json.data as unknown as Record<string, unknown>,
      };
    } catch {
      return { found: false, status: "unknown", rawStatus: "", raw: {} };
    }
  }

  async getPaymentMethods(): Promise<PaymentMethodInfo[]> {
    const { apiUrl, secretKey } = this.cfg();
    if (!apiUrl || !secretKey) return [];
    try {
      const res = await fetch(this.endpoint("/merchant/payment-methods", apiUrl), {
        method: "GET",
        headers: this.authHeaders(secretKey),
        // Payment methods rarely change — let the platform cache briefly.
        next: { revalidate: 300 },
      });
      const json = (await res.json().catch(() => null)) as
        | HarpoonEnvelope<HarpoonPaymentMethod[]>
        | null;
      if (!res.ok || !json?.success || !Array.isArray(json.data)) return [];
      return json.data.map((m) => ({
        provider: m.provider ?? "",
        providerName: m.provider_name ?? m.provider ?? "Mobile Money",
        phoneNumber: m.phone_number ?? "",
        accountName: m.account_name,
        shortCode: m.short_code,
        merchantCode: m.merchant_code ?? null,
        instructions: Array.isArray(m.instructions) ? m.instructions : [],
      }));
    } catch {
      return [];
    }
  }

  async reconcile(input: ReconcileInput): Promise<ReconcileResult> {
    const { apiUrl, secretKey } = this.cfg();
    if (!apiUrl || !secretKey) {
      return { ok: false, error: "HarpoonSMS is not configured." };
    }
    const body: Record<string, unknown> = { transaction_id: input.transactionId };
    if (input.amountCents != null) body.amount = (input.amountCents / 100).toFixed(2);
    if (input.notes) body.notes = input.notes;

    try {
      const res = await fetch(
        this.endpoint(
          `/transactions/${encodeURIComponent(input.reference)}/reconcile`,
          apiUrl
        ),
        {
          method: "POST",
          headers: this.authHeaders(secretKey),
          body: JSON.stringify(body),
          cache: "no-store",
        }
      );
      const json = (await res.json().catch(() => null)) as HarpoonReconcileEnvelope | null;
      // Per Harpoon: only a 2xx means the payment was matched. Gate on status.
      if (!res.ok || !json?.success) {
        // Harpoon's own error.message here is written for operators (e.g.
        // "This transaction id was already used…") — surface it when present,
        // with a neutral fallback for bare HTTP failures.
        return {
          ok: false,
          code: json?.error?.code,
          error:
            json?.error?.message ||
            "The payment couldn't be matched. Check the transaction ID and try again.",
          raw: json ?? undefined,
        };
      }
      const matched = json.data?.matched_amount;
      return {
        ok: true,
        newStatus: json.data?.new_transaction_status ?? "SUCCESS",
        matchedAmountCents:
          matched != null ? Math.round(Number(matched) * 100) : undefined,
        raw: json,
      };
    } catch (err) {
      console.error("[harpoon] reconcile threw", err);
      return {
        ok: false,
        error: "We couldn't reach the payment service to reconcile. Please try again.",
      };
    }
  }
}

function normalizeStatus(raw: string): NormalizedTxStatus {
  switch (raw.toUpperCase()) {
    case "CREATED":
    case "PENDING":
    case "PROCESSING":
      return "pending";
    case "SUCCESS":
    case "OVERPAID":
      return "succeeded";
    case "PARTIAL":
      return "underpaid";
    case "FAILED":
    case "EXPIRED":
      return "failed";
    case "CANCELLED":
      return "canceled";
    case "REFUNDED":
      return "refunded";
    case "MANUAL_REVIEW":
      return "review";
    default:
      return "unknown";
  }
}

// ─── Harpoon wire types (partial — only what we read) ────────────────────────

type HarpoonEnvelope<T> = {
  success: boolean;
  data?: T;
  message?: string;
  error?: { code?: string; message?: string; module?: string };
};

type HarpoonTxData = {
  reference?: string;
  hpn_code?: string;
  checkout_url?: string;
  public_slug?: string;
  status?: string;
  currency?: string;
  amount?: string | number;
  actual_amount?: string | number;
  expected_amount?: string | number;
  client_reference?: string;
  expires_at?: string;
  completed_at?: string;
  timeline?: { completed_at?: string };
  telco?: { timestamp?: string };
};

type HarpoonWebhookPayload = {
  event?: string;
  type?: string;
  reference?: string;
  data?: {
    reference?: string;
    client_reference?: string;
    status?: string;
    amount?: string | number;
    actual_amount?: string | number;
    currency?: string;
    meta?: Record<string, unknown> & { client_reference?: string };
  };
};

type HarpoonPaymentMethod = {
  provider?: string;
  provider_name?: string;
  phone_number?: string;
  merchant_code?: string | null;
  account_name?: string;
  short_code?: string;
  instructions?: string[];
};

type HarpoonReconcileEnvelope = {
  success: boolean;
  data?: {
    new_transaction_status?: string;
    matched_amount?: string | number;
    expected_amount?: string | number;
  };
  error?: { code?: string; message?: string };
};
