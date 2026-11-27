"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { RolePermissions } from "@/lib/auth/permissions";

export const roleKeys = {
  all: ["roles"] as const,
  list: () => [...roleKeys.all, "list"] as const,
};

export type { RolePermissions };

export type CustomRole = {
  id: string;
  org_id: string;
  name: string;
  color: string;
  is_built_in: boolean;
  permissions: RolePermissions;
  employee_count: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type RoleInsert = {
  name: string;
  color?: string;
  permissions?: RolePermissions;
};

const defaultPermissions: RolePermissions = {
  pos_enabled: false,
  back_office_enabled: false,
  pos: [],
  back_office: [],
};

/** Fetch all roles for the current org */
export function useRoles() {
  const supabase = useSupabase();

  return useQuery({
    queryKey: roleKeys.list(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("custom_roles")
        .select("*")
        .order("sort_order", { ascending: true });

      if (error) throw new Error(friendlyErrorMessage(error));
      return data as CustomRole[];
    },
  });
}

/** Create a new custom role */
export function useCreateRole() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useMutation({
    mutationFn: async (input: RoleInsert) => {
      if (!orgId) throw new Error("No organisation");

      // Get next sort_order
      const { data: existing } = await supabase
        .from("custom_roles")
        .select("sort_order")
        .eq("org_id", orgId)
        .order("sort_order", { ascending: false })
        .limit(1);

      const nextSort = (existing?.[0]?.sort_order ?? 0) + 1;

      const { data, error } = await supabase
        .from("custom_roles")
        .insert({
          org_id: orgId,
          name: input.name,
          color: input.color ?? "bg-gray-500",
          is_built_in: false,
          permissions: input.permissions ?? defaultPermissions,
          sort_order: nextSort,
        })
        .select()
        .single();

      if (error) throw new Error(friendlyErrorMessage(error));
      return data as CustomRole;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: roleKeys.all }),
  });
}

/** Update a role's permissions */
export function useUpdateRole() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      name,
      permissions,
    }: {
      id: string;
      name?: string;
      permissions?: RolePermissions;
    }) => {
      const updates: Record<string, unknown> = {};
      if (name !== undefined) updates.name = name;
      if (permissions !== undefined) updates.permissions = permissions;

      const { data, error } = await supabase
        .from("custom_roles")
        .update(updates)
        .eq("id", id)
        .select()
        .single();

      if (error) throw new Error(friendlyErrorMessage(error));
      return data as CustomRole;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: roleKeys.all }),
  });
}

/** Delete a custom role (only non-built-in) */
export function useDeleteRole() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("custom_roles")
        .delete()
        .eq("id", id)
        .eq("is_built_in", false);

      if (error) throw new Error(friendlyErrorMessage(error));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: roleKeys.all }),
  });
}
