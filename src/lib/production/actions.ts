"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type RecipeIngredient = {
  product_id: string;
  variant_id?: string | null;
  quantity: number;
};

export type CreateRecipeInput = {
  product_id: string;
  variant_id?: string | null;
  yield_quantity: number;
  ingredients: RecipeIngredient[];
  notes?: string;
};

export type RecipeActionResult =
  | { ok: true; recipe_id: string }
  | { ok: false; error: string };

/** Create or replace the recipe for a product. */
export async function upsertRecipeAction(
  input: CreateRecipeInput
): Promise<RecipeActionResult> {
  if (!input.ingredients.length) {
    return { ok: false, error: "Add at least one ingredient" };
  }
  if (!Number.isFinite(input.yield_quantity) || input.yield_quantity <= 0) {
    return { ok: false, error: "Yield quantity must be > 0" };
  }
  for (const i of input.ingredients) {
    if (i.product_id === input.product_id) {
      return { ok: false, error: "An ingredient cannot be the same as the output product" };
    }
    if (!Number.isFinite(i.quantity) || i.quantity <= 0) {
      return { ok: false, error: "Every ingredient needs a quantity > 0" };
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

  // Upsert the recipe shell.
  const { data: existing } = await supabase
    .from("production_recipes")
    .select("id")
    .eq("product_id", input.product_id)
    .is("variant_id", input.variant_id ?? null)
    .maybeSingle();

  let recipeId: string;
  if (existing) {
    recipeId = existing.id;
    const { error } = await supabase
      .from("production_recipes")
      .update({
        yield_quantity: input.yield_quantity,
        notes: input.notes?.trim() || null,
        is_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", recipeId);
    if (error) return { ok: false, error: friendlyErrorMessage(error) };
    await supabase.from("production_recipe_items").delete().eq("recipe_id", recipeId);
  } else {
    const { data: created, error } = await supabase
      .from("production_recipes")
      .insert({
        org_id: profile.org_id,
        product_id: input.product_id,
        variant_id: input.variant_id ?? null,
        yield_quantity: input.yield_quantity,
        notes: input.notes?.trim() || null,
      })
      .select("id")
      .single();
    if (error || !created) {
      return {
        ok: false,
        error: friendlyErrorMessage(
          error,
          "Couldn't save the recipe. Please try again."
        ),
      };
    }
    recipeId = created.id;
  }

  const { error: itemsErr } = await supabase
    .from("production_recipe_items")
    .insert(
      input.ingredients.map((i) => ({
        recipe_id: recipeId,
        product_id: i.product_id,
        variant_id: i.variant_id ?? null,
        quantity: i.quantity,
      }))
    );
  if (itemsErr) return { ok: false, error: friendlyErrorMessage(itemsErr) };

  return { ok: true, recipe_id: recipeId };
}

export async function deleteRecipeAction(
  recipeId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("production_recipes")
    .delete()
    .eq("id", recipeId);
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true };
}

export async function produceBatchAction(input: {
  recipe_id: string;
  branch_id: string;
  batches: number;
  notes?: string;
}): Promise<{ ok: true; batch_id: string; output_quantity: number } | { ok: false; error: string }> {
  if (!Number.isFinite(input.batches) || input.batches <= 0) {
    return { ok: false, error: "Batches must be > 0" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("produce_batch", {
    p_recipe_id: input.recipe_id,
    p_branch_id: input.branch_id,
    p_batches: input.batches,
    p_notes: input.notes ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { batch_id: string; output_quantity: number };
  return {
    ok: true,
    batch_id: result.batch_id,
    output_quantity: result.output_quantity,
  };
}
