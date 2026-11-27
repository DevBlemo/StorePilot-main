"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type {
  TransferOrder,
  TransferOrderItem,
} from "@/types/database";

export const transferKeys = {
  all: ["transfers"] as const,
  list: (branchId: string | null) =>
    [...transferKeys.all, "list", branchId ?? "all"] as const,
  detail: (id: string) => [...transferKeys.all, "detail", id] as const,
};

export type TransferWithBranches = TransferOrder & {
  source_branch: { name: string } | null;
  destination_branch: { name: string } | null;
  created_by_profile: { first_name: string; last_name: string } | null;
};

export type TransferDetail = TransferOrder & {
  source_branch: { id: string; name: string } | null;
  destination_branch: { id: string; name: string } | null;
  items: (TransferOrderItem & {
    products: { name: string; unit: string } | null;
  })[];
};

/**
 * Transfer orders involving the current branch (either source or destination).
 * In All Branches mode lists every transfer in the org.
 */
export function useTransfers() {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: transferKeys.list(branch?.id ?? null),
    queryFn: async () => {
      let query = supabase
        .from("transfer_orders")
        .select(
          "*, source_branch:branches!transfer_orders_source_branch_id_fkey(name), destination_branch:branches!transfer_orders_destination_branch_id_fkey(name), created_by_profile:profiles!transfer_orders_created_by_fkey(first_name, last_name)"
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (branch) {
        query = query.or(
          `source_branch_id.eq.${branch.id},destination_branch_id.eq.${branch.id}`
        );
      }
      const { data, error } = await query;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as TransferWithBranches[];
    },
  });
}

export function useTransfer(id: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!id,
    queryKey: transferKeys.detail(id ?? ""),
    queryFn: async () => {
      const { data: t, error: tErr } = await supabase
        .from("transfer_orders")
        .select(
          "*, source_branch:branches!transfer_orders_source_branch_id_fkey(id, name), destination_branch:branches!transfer_orders_destination_branch_id_fkey(id, name)"
        )
        .eq("id", id!)
        .single();
      if (tErr) throw new Error(friendlyErrorMessage(tErr));

      const { data: items, error: itemsErr } = await supabase
        .from("transfer_order_items")
        .select("*, products(name, unit)")
        .eq("transfer_id", id!);
      if (itemsErr) throw new Error(friendlyErrorMessage(itemsErr));

      return { ...(t as TransferOrder), items } as unknown as TransferDetail;
    },
  });
}
