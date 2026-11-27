"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { LOYALTY_ENABLED } from "@/lib/loyalty/status";

const LOYALTY_OFF = "Loyalty points are switched off.";

export type LoyaltyActionResult =
  | { ok: true; remaining_points: number }
  | { ok: false; error: string };

export async function redeemLoyaltyPointsAction(input: {
  customer_id: string;
  points: number;
  order_id?: string | null;
  amount?: number;
  notes?: string;
}): Promise<LoyaltyActionResult> {
  if (!LOYALTY_ENABLED) return { ok: false, error: LOYALTY_OFF };
  if (!Number.isFinite(input.points) || input.points <= 0) {
    return { ok: false, error: "Points must be > 0" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("redeem_loyalty_points", {
    p_customer_id: input.customer_id,
    p_points: Math.floor(input.points),
    p_order_id: input.order_id ?? null,
    p_amount: input.amount ?? null,
    p_notes: input.notes ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { remaining_points: number };
  return { ok: true, remaining_points: result.remaining_points };
}

export async function adjustLoyaltyPointsAction(input: {
  customer_id: string;
  delta: number;
  notes: string;
}): Promise<{ ok: true; new_balance: number } | { ok: false; error: string }> {
  if (!LOYALTY_ENABLED) return { ok: false, error: LOYALTY_OFF };
  if (!Number.isInteger(input.delta) || input.delta === 0) {
    return { ok: false, error: "Adjustment must be a non-zero integer" };
  }
  if (!input.notes.trim()) {
    return { ok: false, error: "A reason note is required" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("adjust_loyalty_points", {
    p_customer_id: input.customer_id,
    p_delta: input.delta,
    p_notes: input.notes.trim(),
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { new_balance: number };
  return { ok: true, new_balance: result.new_balance };
}
