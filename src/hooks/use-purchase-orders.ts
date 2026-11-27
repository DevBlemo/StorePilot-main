"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { PurchaseOrder, PurchaseOrderItem } from "@/types/database";

export const poKeys = {
  all: ["purchase-orders"] as const,
  list: () => [...poKeys.all, "list"] as const,
  detail: (id: string) => [...poKeys.all, "detail", id] as const,
};

export type POWithDetails = PurchaseOrder & {
  suppliers: { name: string } | null;
  profiles: { first_name: string; last_name: string } | null;
  purchase_order_items: (PurchaseOrderItem & {
    products: { name: string } | null;
  })[];
};

export type POInsert = {
  supplier_id: string;
  notes?: string;
  expected_at?: string;
  items: {
    product_id: string;
    quantity: number;
    unit_cost: number;
  }[];
};

export function usePurchaseOrders() {
  const supabase = useSupabase();
  return useQuery({
    queryKey: poKeys.list(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select("*, suppliers(name), profiles!purchase_orders_created_by_fkey(first_name, last_name)")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as (PurchaseOrder & {
        suppliers: { name: string } | null;
        profiles: { first_name: string; last_name: string } | null;
      })[];
    },
  });
}

export function usePurchaseOrder(id: string) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: poKeys.detail(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select(
          "*, suppliers(name), profiles!purchase_orders_created_by_fkey(first_name, last_name), purchase_order_items(*, products:product_id(name))"
        )
        .eq("id", id)
        .single();
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as POWithDetails;
    },
    enabled: !!id,
  });
}

export function useCreatePurchaseOrder() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.organisation?.id);
  const branchId = useAuthStore((s) => s.currentBranch?.id);
  const userId = useAuthStore((s) => s.user?.id);

  return useMutation({
    mutationFn: async (input: POInsert) => {
      if (!orgId || !branchId || !userId)
        throw new Error(
          "Your session is missing some information. Please refresh the page and try again."
        );

      const totalAmount = input.items.reduce(
        (sum, i) => sum + i.quantity * i.unit_cost, 0
      );

      // Create Purchase Order
      const { data: po, error: poError } = await supabase
        .from("purchase_orders")
        .insert({
          org_id: orgId,
          branch_id: branchId,
          supplier_id: input.supplier_id,
          created_by: userId,
          status: "submitted",
          total_amount: totalAmount,
          notes: input.notes ?? null,
          expected_at: input.expected_at ?? null,
        })
        .select("id")
        .single();

      if (poError) throw new Error(friendlyErrorMessage(poError));

      // Create Purchase Order items
      const items = input.items.map((item) => ({
        po_id: po.id,
        product_id: item.product_id,
        quantity: item.quantity,
        unit_cost: item.unit_cost,
        received_qty: 0,
      }));

      const { error: itemsError } = await supabase
        .from("purchase_order_items")
        .insert(items);

      if (itemsError) throw new Error(friendlyErrorMessage(itemsError));

      return po.id;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: poKeys.all }),
  });
}
