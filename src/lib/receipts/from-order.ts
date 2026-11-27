import type { OrderWithDetails } from "@/hooks/use-orders";
import type { ReceiptPayload } from "./share";

/**
 * A stored order, in the shape the receipt senders want.
 *
 * The till builds its payload from the cart it still has in hand; this builds
 * the same payload from a row that has been through the database. Keeping the
 * conversion in one place is what stops a resent receipt quietly disagreeing
 * with the one handed over at the counter.
 */
export function receiptFromOrder(
  order: OrderWithDetails,
  options: {
    businessName: string;
    branchName?: string | null;
    /** settings.receipt_header / receipt_footer. */
    header?: string | null;
    footer?: string | null;
  }
): ReceiptPayload {
  return {
    orderId: order.id,
    ref: `#${order.id.slice(0, 8).toUpperCase()}`,
    businessName: options.businessName,
    branchName: options.branchName ?? null,
    cashierName: order.profiles
      ? `${order.profiles.first_name} ${order.profiles.last_name}`.trim()
      : null,
    customerName: order.customers?.name ?? null,
    customerPhone: order.customers?.phone ?? null,
    customerEmail: order.customers?.email ?? null,
    occurredAt: new Date(order.created_at),
    currency: order.currency,
    lines: order.order_items.map((item) => ({
      name: item.product_name,
      quantity: Number(item.quantity),
      unitName: item.unit_name ?? null,
      unitPrice: Number(item.unit_price),
      total: Number(item.total_amount),
    })),
    subtotal: Number(order.subtotal),
    discount: Number(order.discount_amount),
    tax: Number(order.tax_amount),
    total: Number(order.total_amount),
    // A payment removed when a sale was corrected stays on file as 'failed';
    // it never reached the customer's receipt.
    payments: order.payments.filter((p) => p.status !== "failed").map((p) => {
      // Cash sales at the till record what was handed over and what went back
      // in provider_data; orders predating that carry {} and simply omit it.
      const pd = (p.provider_data ?? {}) as Record<string, unknown>;
      return {
        method: p.method,
        amount: Number(p.amount),
        tendered: typeof pd.tendered === "number" ? pd.tendered : null,
        change: typeof pd.change_due === "number" ? pd.change_due : null,
      };
    }),
    balanceDue:
      order.status === "completed" ? Number(order.balance_due ?? 0) : null,
    header: options.header ?? null,
    footer: options.footer ?? null,
  };
}
