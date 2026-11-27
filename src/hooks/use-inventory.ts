"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Inventory, StockAdjustment, AdjustmentReason } from "@/types/database";

export const inventoryKeys = {
  all: ["inventory"] as const,
  list: (branchId?: string) =>
    [...inventoryKeys.all, "list", branchId ?? "all"] as const,
  history: (productId: string) =>
    [...inventoryKeys.all, "history", productId] as const,
};

export type InventoryWithProduct = Inventory & {
  products: { name: string; unit: string } | null;
  branches?: { name: string } | null;
};

export type StockMovement = StockAdjustment & {
  profiles: { first_name: string; last_name: string } | null;
};

export type StockAdjustmentInput = {
  product_id: string;
  variant_id?: string | null;
  /**
   * Signed change in BASE units — the same unit `inventory.quantity` is kept
   * in. Callers that let a user type "3 boxes" convert before calling; this
   * layer deliberately doesn't, so it stays the single arithmetic contract
   * every other stock writer in the app already follows.
   */
  quantity_change: number;
  reason: AdjustmentReason;
  notes?: string;
  /** What the user actually typed it in, recorded for the history line. */
  unit_code?: string | null;
  unit_name?: string | null;
  unit_factor?: number;
  /**
   * When it happened, for a change entered late (ISO). Leave out for now.
   * The database still records when it was actually entered.
   */
  occurred_at?: string;
};

/**
 * Fetch inventory.
 *
 * - `branchId` arg → that branch's rows.
 * - No arg, currentBranch set → that branch's rows.
 * - No arg, currentBranch null (All Branches) → every row in the org. RLS
 *   already scopes to the tenant; the page client aggregates by product.
 */
export function useInventory(branchId?: string) {
  const supabase = useSupabase();
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);
  // null = All Branches mode; explicit branchId arg always wins.
  const targetBranch =
    branchId !== undefined ? branchId : currentBranch?.id ?? null;

  return useQuery({
    queryKey: inventoryKeys.list(targetBranch ?? "all"),
    queryFn: async () => {
      // `products!inner` makes the join an INNER JOIN so the is_active filter
      // can be applied to it. Without that the archived product's inventory
      // row still comes back — which is why "deleted" products kept showing
      // up here and in the low-stock counts derived from this list.
      let query = supabase
        .from("inventory")
        .select("*, products!inner(name, unit), branches(name)")
        .eq("products.is_active", true)
        .order("updated_at", { ascending: false });

      if (targetBranch) query = query.eq("branch_id", targetBranch);

      const { data, error } = await query;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as InventoryWithProduct[];
    },
    // All Branches mode still needs the org context to be loaded so RLS works.
    enabled: !!orgId,
  });
}

/**
 * Stock-movement history for one product. Branch-scoped by definition —
 * "All Branches" history aggregates across rows from multiple branches.
 */
export function useStockHistory(productId: string) {
  const supabase = useSupabase();
  const branchId = useAuthStore((s) => s.currentBranch?.id);
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    queryKey: [
      ...inventoryKeys.history(productId),
      branchId ?? "all",
    ],
    queryFn: async () => {
      let query = supabase
        .from("stock_adjustments")
        .select("*, profiles:adjusted_by(first_name, last_name), branches(name)")
        .eq("product_id", productId)
        .order("created_at", { ascending: false })
        .limit(50);

      if (branchId) query = query.eq("branch_id", branchId);

      const { data, error } = await query;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as StockMovement[];
    },
    enabled: !!productId && !!orgId,
  });
}

/** Create a stock adjustment with negative stock prevention */
export function useCreateStockAdjustment() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.organisation?.id);
  const branchId = useAuthStore((s) => s.currentBranch?.id);
  const userId = useAuthStore((s) => s.user?.id);

  return useMutation({
    mutationFn: async (input: StockAdjustmentInput) => {
      if (!orgId || !branchId || !userId)
        throw new Error(
          "Your session is missing some information. Please refresh the page and try again."
        );

      // Check current stock level for negative stock prevention
      const { data: existing } = await supabase
        .from("inventory")
        .select("id, quantity")
        .eq("branch_id", branchId)
        .eq("product_id", input.product_id)
        .is("variant_id", input.variant_id ?? null)
        .maybeSingle();

      const currentQty = existing?.quantity ?? 0;
      const newQty = currentQty + input.quantity_change;

      // Prevent negative stock (configurable per org in future)
      if (newQty < 0) {
        throw new Error(
          `Insufficient stock. Current: ${currentQty}, adjustment: ${input.quantity_change}. Would result in ${newQty}.`
        );
      }

      // 1. Record the adjustment for audit trail
      const { error: adjError } = await supabase
        .from("stock_adjustments")
        .insert({
          org_id: orgId,
          branch_id: branchId,
          product_id: input.product_id,
          variant_id: input.variant_id ?? null,
          adjusted_by: userId,
          quantity_change: input.quantity_change,
          reason: input.reason,
          notes: input.notes ?? null,
          unit_code: input.unit_code ?? null,
          unit_name: input.unit_name ?? null,
          unit_factor: input.unit_factor ?? 1,
          ...(input.occurred_at ? { created_at: input.occurred_at } : {}),
        });
      if (adjError) throw new Error(friendlyErrorMessage(adjError));

      // 2. Upsert inventory
      if (existing) {
        const { error } = await supabase
          .from("inventory")
          .update({ quantity: newQty })
          .eq("id", existing.id);
        if (error) throw new Error(friendlyErrorMessage(error));
      } else {
        const { error } = await supabase.from("inventory").insert({
          org_id: orgId,
          branch_id: branchId,
          product_id: input.product_id,
          variant_id: input.variant_id ?? null,
          quantity: input.quantity_change,
        });
        if (error) throw new Error(friendlyErrorMessage(error));
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: inventoryKeys.all });
    },
  });
}

/** Update an inventory record (reorder point, reorder qty, quantity) */
export function useUpdateInventory() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      ...updates
    }: {
      // Thresholds only. The stock figure moves through recorded adjustments.
      id: string;
      reorder_point?: number;
      reorder_qty?: number;
    }) => {
      const { error } = await supabase
        .from("inventory")
        .update(updates)
        .eq("id", id);
      if (error) throw new Error(friendlyErrorMessage(error));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
  });
}

/** Delete an inventory record (stop tracking this product at this branch) */
export function useDeleteInventory() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { data: row, error: readError } = await supabase
        .from("inventory")
        .select("org_id, branch_id, product_id, variant_id, quantity")
        .eq("id", id)
        .maybeSingle();
      if (readError) throw new Error(friendlyErrorMessage(readError));

      // Whatever stock it held leaves with the row, so that goes in Stock
      // history first. If this fails we stop with the stock still counted,
      // which is recoverable. "other" is not a loss: nothing left the shop.
      if (row && Number(row.quantity) !== 0) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        const { error: adjError } = await supabase.from("stock_adjustments").insert({
          org_id: row.org_id,
          branch_id: row.branch_id,
          product_id: row.product_id,
          variant_id: row.variant_id,
          adjusted_by: user?.id ?? null,
          quantity_change: -Number(row.quantity),
          reason: "other",
          notes: "Stock cleared when the product was removed from tracking",
        });
        if (adjError) throw new Error(friendlyErrorMessage(adjError));
      }

      const { error } = await supabase
        .from("inventory")
        .delete()
        .eq("id", id);
      if (error) throw new Error(friendlyErrorMessage(error));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
  });
}

/**
 * The most recent day a product was counted after `since`: a submitted stock
 * take that included it, or a hand-entered count correction. Used to warn
 * before recording a change for an earlier day: if the count already
 * included those goods, recording them again would count them twice.
 */
export function useCountedSince(productId: string | null, since: string | null) {
  const supabase = useSupabase();
  const branchId = useAuthStore((s) => s.currentBranch?.id);

  return useQuery({
    enabled: !!productId && !!since && !!branchId,
    queryKey: [...inventoryKeys.all, "counted_since", branchId, productId, since],
    queryFn: async (): Promise<string | null> => {
      const [takes, corrections] = await Promise.all([
        supabase
          .from("stock_take_items")
          .select("stock_takes!inner(created_at, status, branch_id)")
          .eq("product_id", productId!)
          .eq("is_counted", true)
          .eq("stock_takes.status", "submitted")
          .eq("stock_takes.branch_id", branchId!)
          .gt("stock_takes.created_at", since!)
          .limit(20),
        supabase
          .from("stock_adjustments")
          .select("created_at")
          .eq("branch_id", branchId!)
          .eq("product_id", productId!)
          .eq("reason", "count_correction")
          .gt("created_at", since!)
          .order("created_at", { ascending: false })
          .limit(1),
      ]);
      if (takes.error) throw new Error(friendlyErrorMessage(takes.error));
      if (corrections.error) throw new Error(friendlyErrorMessage(corrections.error));

      const dates = [
        ...(takes.data ?? []).map((row) => {
          const take = row.stock_takes as unknown as { created_at: string } | { created_at: string }[];
          return Array.isArray(take) ? take[0]?.created_at : take?.created_at;
        }),
        ...(corrections.data ?? []).map((row) => row.created_at as string),
      ].filter((d): d is string => !!d);
      return dates.sort().at(-1) ?? null;
    },
  });
}
