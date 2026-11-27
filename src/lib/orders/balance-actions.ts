"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { CheckoutPayment } from "@/lib/checkout/actions";

/**
 * Collect money still owed on a part-paid sale (migration 00094).
 *
 * Each payment becomes its own row on the ORIGINAL order, so the sale keeps
 * one complete payment history: cash and MoMo at the till, then the rest
 * days later. Rows are marked provider_data.kind = 'balance' with the
 * cashier who took the money, so the cash lands in THEIR shift at the time
 * it was collected, not in the shift of the original sale. The order's
 * balance_due updates itself from the payments (database trigger).
 *
 * The customer may pay part of the balance; what's left stays owing.
 */

export type BalancePaymentInput = {
  order_id: string;
  /** Who is taking the money. At the till, the cashier punched in by PIN. */
  cashier_id: string;
  payments: CheckoutPayment[];
};

export type BalancePaymentResult =
  | { ok: true; balance_due: number }
  | { ok: false; error: string };

export async function recordBalancePayment(
  input: BalancePaymentInput
): Promise<BalancePaymentResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .single();
  if (!profile) return { ok: false, error: "Profile not found" };
  const orgId = profile.org_id as string;

  // Same rule as checkout: the named cashier must belong to this org.
  if (input.cashier_id !== user.id) {
    const { data: cashier } = await supabase
      .from("profiles")
      .select("org_id, is_active")
      .eq("id", input.cashier_id)
      .maybeSingle();
    if (!cashier || cashier.org_id !== orgId || !cashier.is_active) {
      return { ok: false, error: "Invalid cashier for this organisation" };
    }
  }

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("id, org_id, status, balance_due")
    .eq("id", input.order_id)
    .eq("org_id", orgId)
    .maybeSingle();
  if (orderError) {
    return {
      ok: false,
      error: /balance_due/.test(orderError.message)
        ? "Part payments need a one-time database update (migration 00094)."
        : friendlyErrorMessage(orderError, "Couldn't load the sale. Please try again."),
    };
  }
  if (!order) return { ok: false, error: "Sale not found" };
  if (order.status !== "completed") {
    return { ok: false, error: "Only a completed sale can take a payment." };
  }

  const balance = Number(order.balance_due ?? 0);
  if (!(balance > 0.005)) {
    return { ok: false, error: "Nothing is owing on this sale." };
  }

  const payments = input.payments.filter((p) => p.amount > 0);
  if (payments.length === 0 || payments.length !== input.payments.length) {
    return { ok: false, error: "Each payment must be more than zero." };
  }
  const total = payments.reduce((s, p) => s + p.amount, 0);
  // Amounts are APPLIED amounts (cash change rides in provider_data), so
  // they can't exceed what's owed.
  if (total > balance + 0.05) {
    return {
      ok: false,
      error: `That's more than the GH₵ ${balance.toFixed(2)} still owing.`,
    };
  }

  const collectedAt = new Date().toISOString();
  const { error: payError } = await supabase.from("payments").insert(
    payments.map((p) => ({
      order_id: order.id,
      org_id: orgId,
      method: p.method,
      amount: Math.round(p.amount * 100) / 100,
      status: "completed" as const,
      provider_ref: p.provider_ref ?? null,
      provider_data: {
        ...(p.provider_data ?? {}),
        kind: "balance",
        collected_by: input.cashier_id,
        collected_at: collectedAt,
      },
    }))
  );
  if (payError) {
    return {
      ok: false,
      error: friendlyErrorMessage(payError, "Couldn't record the payment. Please try again."),
    };
  }

  const { data: after } = await supabase
    .from("orders")
    .select("balance_due")
    .eq("id", order.id)
    .maybeSingle();
  return {
    ok: true,
    balance_due: Number(after?.balance_due ?? Math.max(0, balance - total)),
  };
}

export type CustomerPaymentInput = {
  customer_id: string;
  amount: number;
  method: CheckoutPayment["method"];
  provider_ref?: string;
};

/**
 * A payment from the customer page, against everything they owe.
 *
 * Pays off their part-paid sales first, oldest first, as balance payments on
 * each sale (so the sale, the shift and the payment reports all see it).
 * Whatever is left reduces the rest of their outstanding balance: debt
 * entered by hand, from before part payments existed.
 */
export async function recordCustomerPayment(
  input: CustomerPaymentInput
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!(amount > 0)) return { ok: false, error: "Enter an amount above zero." };

  const { data: customer, error: custError } = await supabase
    .from("customers")
    .select("id, outstanding_balance")
    .eq("id", input.customer_id)
    .maybeSingle();
  if (custError || !customer) return { ok: false, error: "Customer not found" };
  const outstanding = Number(customer.outstanding_balance ?? 0);
  if (amount > outstanding + 0.005) {
    return {
      ok: false,
      error: `That's more than the GH₵ ${outstanding.toFixed(2)} outstanding.`,
    };
  }

  // Their owing sales, oldest first. An error here means migration 00094
  // isn't in yet: then there are no sale balances, only the hand-kept one.
  const { data: owing, error: owingError } = await supabase
    .from("orders")
    .select("id, balance_due")
    .eq("customer_id", input.customer_id)
    .eq("status", "completed")
    .gt("balance_due", 0)
    .order("created_at", { ascending: true });

  let left = amount;
  for (const o of owingError ? [] : owing ?? []) {
    if (left <= 0.005) break;
    const part = Math.min(left, Number(o.balance_due));
    const res = await recordBalancePayment({
      order_id: o.id as string,
      cashier_id: user.id,
      payments: [
        {
          method: input.method,
          amount: Math.round(part * 100) / 100,
          ...(input.provider_ref ? { provider_ref: input.provider_ref } : {}),
        },
      ],
    });
    if (!res.ok) return res;
    left = Math.round((left - part) * 100) / 100;
  }

  // The rest: debt that isn't tied to a sale. The trigger has already taken
  // the sale payments off the customer's balance, so re-read it.
  if (left > 0.005) {
    const { data: now } = await supabase
      .from("customers")
      .select("outstanding_balance")
      .eq("id", input.customer_id)
      .maybeSingle();
    const { error } = await supabase
      .from("customers")
      .update({
        outstanding_balance: Math.max(0, Number(now?.outstanding_balance ?? 0) - left),
      })
      .eq("id", input.customer_id);
    if (error) {
      return {
        ok: false,
        error: friendlyErrorMessage(error, "Couldn't record the payment. Please try again."),
      };
    }
  }

  return { ok: true };
}
