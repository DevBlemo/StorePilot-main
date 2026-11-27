"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type CreateTransferInput = {
  source_branch_id: string;
  destination_branch_id: string;
  items: {
    product_id: string;
    variant_id?: string | null;
    quantity: number;
  }[];
  notes?: string;
};

export type TransferActionResult =
  | { ok: true; transfer_id: string }
  | { ok: false; error: string };

/** Create a draft transfer order. No stock is moved yet. */
export async function createTransferAction(
  input: CreateTransferInput
): Promise<TransferActionResult> {
  if (input.source_branch_id === input.destination_branch_id) {
    return { ok: false, error: "Source and destination must be different branches" };
  }
  if (!input.items.length) {
    return { ok: false, error: "Add at least one item to transfer" };
  }
  for (const i of input.items) {
    if (!i.product_id) {
      return { ok: false, error: "Every line must reference a product" };
    }
    if (!Number.isFinite(i.quantity) || i.quantity <= 0) {
      return { ok: false, error: "Every line must have quantity > 0" };
    }
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .single();
  if (!profile) return { ok: false, error: "Profile not found" };

  const { data: transfer, error: createErr } = await supabase
    .from("transfer_orders")
    .insert({
      org_id: profile.org_id,
      source_branch_id: input.source_branch_id,
      destination_branch_id: input.destination_branch_id,
      status: "draft",
      created_by: user.id,
      notes: input.notes?.trim() || null,
    })
    .select("id")
    .single();

  if (createErr || !transfer) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        createErr,
        "Couldn't create the transfer. Please try again."
      ),
    };
  }

  const { error: itemsErr } = await supabase
    .from("transfer_order_items")
    .insert(
      input.items.map((i) => ({
        transfer_id: transfer.id,
        product_id: i.product_id,
        variant_id: i.variant_id ?? null,
        quantity: i.quantity,
      }))
    );
  if (itemsErr) {
    // Roll back the parent so we don't leave an empty draft.
    await supabase.from("transfer_orders").delete().eq("id", transfer.id);
    return { ok: false, error: friendlyErrorMessage(itemsErr) };
  }

  return { ok: true, transfer_id: transfer.id };
}

export async function shipTransferAction(
  transferId: string
): Promise<TransferActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ship_transfer", {
    p_transfer_id: transferId,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { transfer_id: string };
  return { ok: true, transfer_id: result.transfer_id };
}

export async function receiveTransferAction(
  transferId: string,
  items: { item_id: string; received_qty: number }[]
): Promise<TransferActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("receive_transfer", {
    p_transfer_id: transferId,
    p_items: items,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { transfer_id: string };
  return { ok: true, transfer_id: result.transfer_id };
}

export async function cancelTransferAction(
  transferId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_transfer", {
    p_transfer_id: transferId,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true };
}
