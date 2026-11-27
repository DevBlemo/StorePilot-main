"use client";

import { v4 as uuidv4 } from "uuid";
import { db } from "@/lib/offline/db";
import { syncEngine } from "@/lib/offline/sync-engine";
import { processCheckout, type CheckoutInput } from "@/lib/checkout/actions";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * Checkout bridge — single entry point used by the POS terminal.
 *
 * Online: calls the server action `processCheckout` which performs the full
 *         transactional checkout (stock validation, order, items, payments,
 *         inventory decrement, loyalty).
 *
 * Offline: writes the order shell to IndexedDB and enqueues an `orders`
 *          insert job. The sync engine retries with backoff once
 *          connectivity is restored. The server-side `offline_id` UNIQUE
 *          constraint deduplicates if the user retries while we were
 *          actually online but the response was lost in transit.
 *
 * Returns `{ ok: true, order_id }` for online success and
 * `{ ok: true, queued: true, offline_id }` for offline-queued orders.
 */
export type CheckoutBridgeResult =
  | { ok: true; order_id: string; queued?: false }
  | { ok: true; queued: true; offline_id: string }
  | { ok: false; error: string };

export async function submitCheckout(
  input: CheckoutInput
): Promise<CheckoutBridgeResult> {
  const isOnline =
    typeof navigator === "undefined" ? true : navigator.onLine;

  if (isOnline) {
    try {
      const result = await processCheckout(input);
      if (result.ok) return { ok: true, order_id: result.order_id };
      return { ok: false, error: result.error };
    } catch (err) {
      // Network/transport errors during a server-action invocation throw.
      // Fall through to the offline path so the sale isn't lost.
      const message = err instanceof Error ? err.message : "Network error";
      // Only treat as offline-recoverable if it really looks like a network
      // failure — schema/validation errors should surface to the cashier.
      if (!/network|fetch|failed/i.test(message)) {
        return {
          ok: false,
          error: friendlyErrorMessage(
            err,
            "The sale couldn't be completed. Please try again."
          ),
        };
      }
    }
  }

  // Offline path: write a local snapshot + queue an insert job.
  const offlineOrder = {
    id: uuidv4(),
    offline_id: input.offline_id,
    org_id: "pending", // server overwrites; set placeholder for the type
    branch_id: input.branch_id,
    customer_id: input.customer_id ?? undefined,
    cashier_id: input.cashier_id,
    order_number: input.offline_id.slice(0, 8).toUpperCase(),
    status: "completed",
    subtotal: input.subtotal,
    discount_amount: input.discount_amount,
    tax_amount: input.tax_amount,
    total_amount: input.total_amount,
    currency: input.currency,
    source: "pos",
    sync_status: "pending" as const,
    items: input.items.map((i) => ({
      product_id: i.product_id,
      variant_id: i.variant_id ?? undefined,
      product_name: i.product_name,
      quantity: i.quantity,
      unit_price: i.unit_price,
      discount_amount: i.discount_amount,
      tax_amount: i.tax_amount,
      total: i.total_amount,
      notes: i.notes,
      unit_code: i.unit_code ?? null,
    })),
    payments: input.payments.map((p) => ({
      method: p.method,
      amount: p.amount,
      reference: p.provider_ref,
      provider_data: p.provider_data,
      status: "completed",
    })),
    notes: input.notes,
    created_at: new Date().toISOString(),
  };

  await db.orders.put(offlineOrder);

  // Queue the full CheckoutInput. The sync engine's __checkout__ branch will
  // replay processCheckout(payload) on reconnect, preserving stock validation,
  // payments, inventory decrement and loyalty side-effects.
  await syncEngine.enqueue({
    table_name: "__checkout__",
    operation: "insert",
    offline_id: input.offline_id,
    payload: input as unknown as Record<string, unknown>,
  });

  return { ok: true, queued: true, offline_id: input.offline_id };
}
