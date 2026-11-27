"use client";

import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { AuditLog } from "@/types/database";

export type AuditLogEntry = AuditLog & {
  profiles: {
    first_name: string;
    last_name: string;
    email: string;
  } | null;
};

export const auditLogKeys = {
  all: ["audit_logs"] as const,
  list: (filters: { entityType?: string; action?: string; limit?: number }) =>
    [...auditLogKeys.all, "list", filters] as const,
};

/**
 * Corrections made to one sale, newest first. Empty for roles that can't read
 * the activity trail (audit_logs RLS: owners, admins and managers).
 */
export function useSaleEdits(orderId: string) {
  return useQuery({
    queryKey: [...auditLogKeys.all, "sale_edits", orderId] as const,
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("audit_logs")
        .select(`*, profiles:user_id ( first_name, last_name, email )`)
        .eq("action", "sale_edited")
        .eq("entity_id", orderId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as unknown as AuditLogEntry[];
    },
  });
}

export function useAuditLog(
  filters: { entityType?: string; action?: string; limit?: number } = {}
) {
  const limit = filters.limit ?? 100;
  return useQuery({
    queryKey: auditLogKeys.list(filters),
    queryFn: async () => {
      const supabase = createClient();
      let q = supabase
        .from("audit_logs")
        .select(
          `*, profiles:user_id ( first_name, last_name, email )`
        )
        .order("created_at", { ascending: false })
        .limit(limit);
      if (filters.entityType) q = q.eq("entity_type", filters.entityType);
      if (filters.action) q = q.eq("action", filters.action);
      const { data, error } = await q;
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as unknown as AuditLogEntry[];
    },
  });
}
