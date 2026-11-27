"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type StartStockTakeInput = {
  branch_id: string;
  category_id?: string | null;
  /** Count only products with no category. Takes precedence over category_id. */
  uncategorised?: boolean;
  notes?: string | null;
};

export type StartStockTakeResult =
  /** stock_take_id is null when no products matched the scope — the DB
   *  deletes the empty draft rather than leaving it around. */
  | { ok: true; stock_take_id: string | null; lines_seeded: number }
  | { ok: false; error: string };

/** Begin a new draft stocktake at the given branch, optionally filtered by category. */
export async function startStockTakeAction(
  input: StartStockTakeInput
): Promise<StartStockTakeResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_stock_take", {
    p_branch_id: input.branch_id,
    p_category_id: input.category_id ?? null,
    p_notes: input.notes ?? null,
    p_uncategorised: input.uncategorised ?? false,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { stock_take_id: string | null; lines_seeded: number };
  return {
    ok: true,
    stock_take_id: result.stock_take_id,
    lines_seeded: result.lines_seeded,
  };
}

/** Record a counted quantity against a single line. */
export async function recordCountAction(
  stockTakeItemId: string,
  countedQty: number,
  notes?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!Number.isFinite(countedQty) || countedQty < 0) {
    return { ok: false, error: "Counted quantity must be 0 or greater" };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("stock_take_items")
    .update({
      counted_qty: countedQty,
      is_counted: true,
      notes: notes?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", stockTakeItemId);
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true };
}

/**
 * Add a product to a draft stocktake that wasn't seeded into it — e.g. an
 * uncategorised product missed by a category scope, or one with no stock
 * record yet. The expected quantity is snapshotted from inventory server-side
 * (0 when no stock row exists), the same way seeding does it.
 */
export async function addStockTakeLineAction(input: {
  stock_take_id: string;
  product_id: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createClient();

  const { data: take, error: takeError } = await supabase
    .from("stock_takes")
    .select("id, branch_id, status")
    .eq("id", input.stock_take_id)
    .single();
  if (takeError || !take) {
    return {
      ok: false,
      error: friendlyErrorMessage(takeError, "Stocktake not found."),
    };
  }
  if (take.status !== "draft") {
    return { ok: false, error: "This stocktake has already been closed." };
  }

  const { data: existing } = await supabase
    .from("stock_take_items")
    .select("id")
    .eq("stock_take_id", input.stock_take_id)
    .eq("product_id", input.product_id)
    .is("variant_id", null)
    .maybeSingle();
  if (existing) {
    return { ok: false, error: "That product is already in this stocktake." };
  }

  const { data: inv } = await supabase
    .from("inventory")
    .select("quantity")
    .eq("branch_id", take.branch_id)
    .eq("product_id", input.product_id)
    .is("variant_id", null)
    .maybeSingle();

  const { data, error } = await supabase
    .from("stock_take_items")
    .insert({
      stock_take_id: input.stock_take_id,
      product_id: input.product_id,
      expected_qty: Number(inv?.quantity ?? 0),
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, id: data.id };
}

export async function submitStockTakeAction(
  stockTakeId: string
): Promise<
  | { ok: true; stock_take_id: string; adjustments_posted: number }
  | { ok: false; error: string }
> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_stock_take", {
    p_stock_take_id: stockTakeId,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { stock_take_id: string; adjustments_posted: number };
  return {
    ok: true,
    stock_take_id: result.stock_take_id,
    adjustments_posted: result.adjustments_posted,
  };
}

export async function cancelStockTakeAction(
  stockTakeId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("stock_takes")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("id", stockTakeId)
    .eq("status", "draft");
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true };
}
