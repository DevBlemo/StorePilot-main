"use server";

import { createClient } from "@/lib/supabase/server";
import { loadGuardedSession } from "@/lib/auth/guard";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * An owner correcting a completed sale. All the work, and the real permission
 * check, is in the database function edit_completed_sale (migration 00096), so
 * the correction lands whole or not at all. The check here only gives a clear
 * answer sooner.
 */

export type EditSaleLine = {
  id: string;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  remove?: boolean;
};

export type EditSalePayment = {
  /** Absent for a payment that wasn't recorded at the time. */
  id?: string;
  method: string;
  /** 0 cancels the payment. */
  amount: number;
};

export type EditSaleInput = {
  order_id: string;
  /** Only the lines that changed. */
  items: EditSaleLine[];
  /** Discount on the whole sale. Null leaves it as it is. */
  order_discount: number | null;
  /** Only the payments that changed. */
  payments: EditSalePayment[];
  reason: string;
};

export type EditSaleResult =
  | {
      ok: true;
      previous_total: number;
      total: number;
      balance_due: number;
      /** The sale's shift is closed, so its count stays as recorded. */
      shift_closed: boolean;
      stock_moved: boolean;
    }
  | { ok: false; error: string };

export async function editCompletedSale(input: EditSaleInput): Promise<EditSaleResult> {
  const session = await loadGuardedSession();
  if (!session.user) return { ok: false, error: "You need to sign in again." };
  if ((session.effectiveRole ?? "").toLowerCase() !== "owner") {
    return { ok: false, error: "Only the business owner can change a completed sale." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("edit_completed_sale", {
    p_order_id: input.order_id,
    p_items: input.items,
    p_order_discount: input.order_discount,
    p_payments: input.payments,
    p_reason: input.reason,
  });

  if (error) {
    // Not installed yet: PostgREST can't find the function.
    if (error.code === "PGRST202" || error.code === "42883") {
      return {
        ok: false,
        error: "Changing sales needs a one-time database update (migrations 00094 and 00096).",
      };
    }
    // The function's own refusals are written for the person reading them.
    if (error.code === "P0001" || error.code === "42501") {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: friendlyErrorMessage(error, "Couldn't save the changes. Please try again.") };
  }

  const r = data as {
    previous_total: number;
    total: number;
    balance_due: number;
    shift_closed: boolean;
    stock_moved: boolean;
  };
  return {
    ok: true,
    previous_total: Number(r.previous_total),
    total: Number(r.total),
    balance_due: Number(r.balance_due),
    shift_closed: Boolean(r.shift_closed),
    stock_moved: Boolean(r.stock_moved),
  };
}
