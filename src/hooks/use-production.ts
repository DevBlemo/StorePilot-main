"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type {
  ProductionBatch,
  ProductionRecipe,
  ProductionRecipeItem,
} from "@/types/database";

export const productionKeys = {
  all: ["production"] as const,
  recipes: () => [...productionKeys.all, "recipes"] as const,
  recipe: (id: string) => [...productionKeys.all, "recipe", id] as const,
  batches: (branchId: string | null) =>
    [...productionKeys.all, "batches", branchId ?? "all"] as const,
};

export type RecipeWithProduct = ProductionRecipe & {
  products: { id: string; name: string; unit: string } | null;
  ingredient_count: number;
};

export type RecipeDetail = ProductionRecipe & {
  products: { id: string; name: string; unit: string } | null;
  ingredients: (ProductionRecipeItem & {
    products: { name: string; unit: string } | null;
  })[];
};

export function useRecipes() {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: productionKeys.recipes(),
    queryFn: async () => {
      const [recipesResult, itemCountsResult] = await Promise.all([
        supabase
          .from("production_recipes")
          .select("*, products(id, name, unit)")
          .order("created_at", { ascending: false }),
        supabase
          .from("production_recipe_items")
          .select("recipe_id"),
      ]);
      if (recipesResult.error) throw recipesResult.error;
      if (itemCountsResult.error) throw itemCountsResult.error;

      const counts = new Map<string, number>();
      for (const row of (itemCountsResult.data as { recipe_id: string }[] | null) ?? []) {
        counts.set(row.recipe_id, (counts.get(row.recipe_id) ?? 0) + 1);
      }

      return (recipesResult.data as RecipeWithProduct[]).map((r) => ({
        ...r,
        ingredient_count: counts.get(r.id) ?? 0,
      }));
    },
  });
}

export function useRecipe(id: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!id,
    queryKey: productionKeys.recipe(id ?? ""),
    queryFn: async () => {
      const [parent, items] = await Promise.all([
        supabase
          .from("production_recipes")
          .select("*, products(id, name, unit)")
          .eq("id", id!)
          .single(),
        supabase
          .from("production_recipe_items")
          .select("*, products(name, unit)")
          .eq("recipe_id", id!),
      ]);
      if (parent.error) throw parent.error;
      if (items.error) throw items.error;
      return {
        ...(parent.data as ProductionRecipe),
        ingredients: items.data,
      } as unknown as RecipeDetail;
    },
  });
}

export function useProductionBatches() {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);
  return useQuery({
    enabled: !!orgId,
    queryKey: productionKeys.batches(branch?.id ?? null),
    queryFn: async () => {
      let q = supabase
        .from("production_batches")
        .select(
          "*, recipes:production_recipes(id, products(name, unit)), profiles:produced_by(first_name, last_name), branches(name)"
        )
        .order("created_at", { ascending: false })
        .limit(50);
      if (branch) q = q.eq("branch_id", branch.id);
      const { data, error } = await q;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as (ProductionBatch & {
        recipes: { id: string; products: { name: string; unit: string } | null } | null;
        profiles: { first_name: string; last_name: string } | null;
        branches: { name: string } | null;
      })[];
    },
  });
}
