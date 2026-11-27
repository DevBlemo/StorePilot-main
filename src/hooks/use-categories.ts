"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Category } from "@/types/database";

// ─── Query keys ──────────────────────────────────────────────────────────────

export const categoryKeys = {
  all: ["categories"] as const,
  list: (branchId: string | null) =>
    [...categoryKeys.all, "list", branchId ?? "no-branch"] as const,
};

// ─── Types ───────────────────────────────────────────────────────────────────

export type CategoryInsert = {
  name: string;
  description?: string;
  parent_id?: string | null;
  sort_order?: number;
};

export type CategoryUpdate = Partial<CategoryInsert> & {
  is_active?: boolean;
};

// ─── Hooks ───────────────────────────────────────────────────────────────────

/**
 * Fetch active categories for the user's current branch.
 *
 * Categories are branch-scoped since migration 00041 — each branch has
 * its own list (existing categories were duplicated across branches
 * during the migration). RLS still scopes by org; the extra
 * branch_id filter narrows it to the active till.
 */
export function useCategories() {
  const supabase = useSupabase();
  const branchId = useAuthStore((s) => s.currentBranch?.id ?? null);

  return useQuery({
    enabled: !!branchId,
    queryKey: categoryKeys.list(branchId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("categories")
        .select("*")
        .eq("branch_id", branchId!)
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });

      if (error) throw new Error(friendlyErrorMessage(error));
      return data as Category[];
    },
  });
}

/** Create a new category in the user's current branch. */
export function useCreateCategory() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.organisation?.id);
  const branchId = useAuthStore((s) => s.currentBranch?.id);

  return useMutation({
    mutationFn: async (input: CategoryInsert) => {
      if (!orgId) throw new Error("No organisation selected");
      if (!branchId) throw new Error("No active branch selected");
      const { data, error } = await supabase
        .from("categories")
        .insert({
          org_id: orgId,
          branch_id: branchId,
          name: input.name,
          description: input.description ?? null,
          parent_id: input.parent_id ?? null,
          sort_order: input.sort_order ?? 0,
        })
        .select()
        .single();

      if (error) throw new Error(friendlyErrorMessage(error));
      return data as Category;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });
}

/** Update an existing category */
export function useUpdateCategory() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      ...updates
    }: CategoryUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from("categories")
        .update(updates)
        .eq("id", id)
        .select()
        .single();

      if (error) throw new Error(friendlyErrorMessage(error));
      return data as Category;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });
}

/** Soft-delete a category (set is_active = false) */
export function useDeleteCategory() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("categories")
        .update({ is_active: false })
        .eq("id", id);

      if (error) throw new Error(friendlyErrorMessage(error));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });
}
