"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Branch } from "@/types/database";

export const branchKeys = {
  all: ["branches"] as const,
  list: () => [...branchKeys.all, "list"] as const,
};

export function useBranches() {
  return useQuery({
    queryKey: branchKeys.list(),
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("branches")
        .select("*")
        .order("created_at", { ascending: true });
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as Branch[];
    },
  });
}

/**
 * Mutation wrapper for setBranchActiveAction.
 * Actions return typed results; we convert failures into thrown errors so
 * React Query's onError/onSuccess paths work naturally.
 */
export function useSetBranchActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const { setBranchActiveAction } = await import(
        "@/lib/branches/actions"
      );
      const result = await setBranchActiveAction(id, isActive);
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: branchKeys.all });
    },
  });
}
