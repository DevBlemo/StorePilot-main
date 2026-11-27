"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Profile, UserRole } from "@/types/database";

export const staffKeys = {
  all: ["staff"] as const,
  list: (branch: string) => [...staffKeys.all, "list", branch] as const,
};

export type StaffBranchAssignment = {
  branch_id: string;
  is_primary: boolean;
  branches: { name: string } | null;
};

export type StaffMember = Profile & {
  /** Direct FK to profiles.branch_id — the "primary" branch hint. */
  branches: { name: string } | null;
  /** Authoritative list of branches this employee can work at (00020+). */
  profile_branches: StaffBranchAssignment[];
};

/**
 * Fetch staff. Branch scope resolves from the auth store unless an explicit
 * `branchId` is passed:
 *   - branchId arg → that branch
 *   - no arg, currentBranch set → that branch
 *   - no arg, currentBranch null → org-wide ("All Branches")
 *
 * Migration 00020 made profile_branches authoritative. Single-branch scope
 * uses a two-step query: pull profile_ids assigned to that branch, then
 * fetch their full profiles. All-branches mode skips the first step and
 * returns every profile with their full assignment list embedded.
 */
export function useStaff(branchId?: string | null) {
  const supabase = useSupabase();
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const target = branchId !== undefined ? branchId : currentBranch?.id ?? null;

  return useQuery({
    queryKey: staffKeys.list(target ?? "all"),
    queryFn: async () => {
      let allowedIds: Set<string> | null = null;

      if (target) {
        const { data: rows, error: idErr } = await supabase
          .from("profile_branches")
          .select("profile_id")
          .eq("branch_id", target);
        if (idErr) throw new Error(friendlyErrorMessage(idErr));
        allowedIds = new Set((rows ?? []).map((r) => r.profile_id as string));
        if (allowedIds.size === 0) return [];
      }

      // Disambiguate the embeds: profiles has direct branches FK
      // (branch_id) AND the indirect path through profile_branches.
      let query = supabase
        .from("profiles")
        .select(
          "*, branches!branch_id(name), profile_branches(branch_id, is_primary, branches!branch_id(name))"
        )
        .order("created_at", { ascending: true });

      if (allowedIds) {
        query = query.in("id", Array.from(allowedIds));
      }

      const { data, error } = await query;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as StaffMember[];
    },
  });
}

export function useUpdateStaffRole() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, role }: { id: string; role: UserRole }) => {
      // Route through the server action so Owner-role rules are enforced
      // with friendly errors (and before the DB trigger fires).
      const { updateEmployeeRoleAction } = await import(
        "@/lib/employees/actions"
      );
      const result = await updateEmployeeRoleAction(id, role);
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: staffKeys.all }),
  });
}

/**
 * Set or change a staff member's POS PIN. Plaintext travels to the server
 * action over HTTPS, then bcrypt-hashed by the set_employee_pin RPC. The
 * profiles.pin_hash column never holds plaintext after migration 00013.
 */
export function useUpdateStaffPin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, pin }: { id: string; pin: string }) => {
      const { setEmployeePinAction } = await import(
        "@/lib/employees/actions"
      );
      const result = await setEmployeePinAction(id, pin);
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: staffKeys.all }),
  });
}

export function useClearStaffPin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { clearEmployeePinAction } = await import(
        "@/lib/employees/actions"
      );
      const result = await clearEmployeePinAction(id);
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: staffKeys.all }),
  });
}

export function useDeactivateStaff() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("profiles")
        .update({ is_active: false })
        .eq("id", id);
      if (error) throw new Error(friendlyErrorMessage(error));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: staffKeys.all }),
  });
}

export function useReactivateStaff() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("profiles")
        .update({ is_active: true })
        .eq("id", id);
      if (error) throw new Error(friendlyErrorMessage(error));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: staffKeys.all }),
  });
}

/**
 * Check if a PIN is available at a specific branch. Useful for real-time
 * validation in PIN assignment UI.
 */
export function useCheckPinAvailability() {
  return useMutation({
    mutationFn: async ({ pin, branchId }: { pin: string; branchId: string }) => {
      const { checkPinAvailabilityAction } = await import(
        "@/lib/employees/actions"
      );
      const result = await checkPinAvailabilityAction(pin, branchId);
      return result;
    },
  });
}
