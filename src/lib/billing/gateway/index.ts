import "server-only";
import { HarpoonGateway } from "./harpoon";
import type { PaymentGateway } from "./types";

export type { PaymentGateway } from "./types";

/**
 * Resolve a payment gateway adapter by provider name.
 *
 * Default provider is Harpoon. To add a new provider:
 *   1. Implement the PaymentGateway interface in a new file under this folder.
 *   2. Add a branch in the switch below.
 *   3. The webhook route /api/webhooks/payments/[provider] picks it up
 *      automatically via this function.
 */
export function getGateway(provider?: string): PaymentGateway {
  const name = provider?.toLowerCase() ?? defaultGatewayName();
  switch (name) {
    case "harpoon":
      return new HarpoonGateway();
    default:
      throw new Error(`Unknown payment gateway: ${name}`);
  }
}

export function defaultGatewayName(): string {
  return process.env.PAYMENT_PROVIDER?.toLowerCase() ?? "harpoon";
}

/** Resolve the public site URL for building callback / webhook URLs. */
export function siteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null) ??
    "http://localhost:3000";
  // Strip any trailing slash so `${siteUrl()}/api/...` never double-slashes.
  return raw.replace(/\/+$/, "");
}

/**
 * Server-to-server webhook URL Harpoon calls when a transaction settles.
 * Must match the endpoint registered in the Harpoon dashboard.
 */
export function webhookUrl(provider: string): string {
  return `${siteUrl()}/api/webhooks/payments/${provider}`;
}
