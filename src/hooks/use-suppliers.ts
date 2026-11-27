"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Supplier } from "@/types/database";

export const supplierKeys = {
  all: ["suppliers"] as const,
  list: (branch: string) => [...supplierKeys.all, "list", branch] as const,
};

export type SupplierWithBranch = Supplier & {
  branches?: { name: string } | null;
};

export type SupplierInsert = {
  name: string;
  contact_name?: string;
  email?: string;
  phone?: string;
  address?: string;
  payment_terms?: string;
  notes?: string;
  /** Branch this supplier belongs to. Required since 00019. */
  branch_id: string;
};

export type SupplierUpdate = Omit<Partial<SupplierInsert>, "branch_id"> & {
  is_active?: boolean;
};

/**
 * Fetch suppliers, scoped by branch:
 *   - branchId arg → that branch's suppliers
 *   - no arg, currentBranch set → that branch
 *   - no arg, currentBranch null (All Branches) → org-wide
 *
 * In All Branches mode the query embeds the branch row so the page client
 * can show a Branch column. Disambiguator (!branch_id) protects against
 * future ambiguity if another join table starts referencing branches.
 */
export function useSuppliers(branchId?: string) {
  const supabase = useSupabase();
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const target =
    branchId !== undefined ? branchId : currentBranch?.id ?? null;

  return useQuery({
    queryKey: supplierKeys.list(target ?? "all"),
    queryFn: async () => {
      let query = supabase
        .from("suppliers")
        .select("*, branches!branch_id(name)")
        .eq("is_active", true)
        .order("name");

      if (target) query = query.eq("branch_id", target);

      const { data, error } = await query;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as SupplierWithBranch[];
    },
  });
}

export function useCreateSupplier() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useMutation({
    mutationFn: async (input: SupplierInsert) => {
      if (!orgId) throw new Error("No organisation");
      if (!input.branch_id) throw new Error("Branch is required");
      const { data, error } = await supabase
        .from("suppliers")
        .insert({ org_id: orgId, ...input })
        .select()
        .single();
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as Supplier;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: supplierKeys.all }),
  });
}

export function useUpdateSupplier() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...updates }: SupplierUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from("suppliers")
        .update(updates)
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as Supplier;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: supplierKeys.all }),
  });
}

export function useDeleteSupplier() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("suppliers")
        .update({ is_active: false })
        .eq("id", id);
      if (error) throw new Error(friendlyErrorMessage(error));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: supplierKeys.all }),
  });
}
