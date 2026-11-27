"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { toUnitCode } from "@/lib/units";
import type { ProductUnit } from "@/types/database";

export const productUnitKeys = {
  all: ["product_units"] as const,
  byProduct: (productId: string) =>
    [...productUnitKeys.all, "product", productId] as const,
  byBranch: (branchId: string | null) =>
    [...productUnitKeys.all, "branch", branchId ?? "none"] as const,
};

export type ProductUnitDraft = {
  /** Present when editing an existing row. */
  id?: string;
  name: string;
  /** Base units contained in one of these. Must be > 1. */
  factor: number;
  /** null = derive from base_price * factor. */
  price?: number | null;
  is_stock_unit?: boolean;
  is_default_sale_unit?: boolean;
  is_sellable?: boolean;
};

/** Units configured for one product, smallest first. */
export function useProductUnits(productId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!productId,
    queryKey: productUnitKeys.byProduct(productId ?? ""),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("product_units")
        .select("*")
        .eq("product_id", productId!)
        .order("sort_order", { ascending: true })
        .order("factor", { ascending: true });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as ProductUnit[];
    },
  });
}

/**
 * Every configured unit in the active branch's catalogue, indexed by
 * product_id.
 *
 * One query rather than one per product: the POS grid, the inventory list and
 * the adjustment dialog all need units for many products at once, and only
 * multi-unit products have rows here at all — for the typical single-unit
 * shop this returns nothing and costs nothing.
 */
export function useBranchProductUnits() {
  const supabase = useSupabase();
  const branchId = useAuthStore((s) => s.currentBranch?.id ?? null);
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useQuery({
    enabled: !!orgId,
    queryKey: productUnitKeys.byBranch(branchId),
    queryFn: async () => {
      // Inner join so a branch filter can be applied to the parent product;
      // in All Branches mode we take the org-wide set (RLS scopes it).
      let query = supabase
        .from("product_units")
        .select("*, products!inner(branch_id)")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("factor", { ascending: true });

      if (branchId) query = query.eq("products.branch_id", branchId);

      const { data, error } = await query;
      if (error) throw new Error(friendlyErrorMessage(error));

      const byProduct = new Map<string, ProductUnit[]>();
      for (const row of (data ?? []) as (ProductUnit & {
        products?: unknown;
      })[]) {
        // Drop the join artefact so callers get clean ProductUnit rows.
        const { products: _joined, ...unit } = row;
        void _joined;
        const list = byProduct.get(unit.product_id);
        if (list) list.push(unit as ProductUnit);
        else byProduct.set(unit.product_id, [unit as ProductUnit]);
      }
      return byProduct;
    },
  });
}

/**
 * Replace the full unit set for a product — same contract as
 * useReplaceProductVariants: drops rows whose ids aren't in the draft list,
 * upserts the rest.
 *
 * Deactivates rather than deletes any unit that has been transacted in. An
 * order line stamped `unit_code = 'box'` is only readable while the box's
 * factor is still on record; hard-deleting it would leave historical
 * receipts and stock movements unable to say what was actually sold.
 */
export function useReplaceProductUnits() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useMutation({
    mutationFn: async ({
      productId,
      drafts,
    }: {
      productId: string;
      drafts: ProductUnitDraft[];
    }) => {
      if (!orgId) throw new Error("No organisation selected");

      const { data: existing, error: fetchErr } = await supabase
        .from("product_units")
        .select("id, code")
        .eq("product_id", productId);
      if (fetchErr) throw new Error(friendlyErrorMessage(fetchErr));

      const existingRows = (existing as { id: string; code: string }[]) ?? [];
      const idByCode = new Map(existingRows.map((r) => [r.code, r.id]));

      // Resolve each draft to the row it will actually write BEFORE deciding
      // what to drop. A draft with no id but a code that matches a retired row
      // is a re-add of that unit — it has to reuse the row, because
      // UNIQUE (product_id, code) covers inactive rows too and a plain insert
      // would collide with the tombstone.
      const resolved = drafts
        .map((d) => ({ ...d, name: d.name.trim() }))
        .filter((d) => d.name.length > 0)
        .map((d) => ({
          draft: d,
          code: toUnitCode(d.name),
          id: d.id ?? idByCode.get(toUnitCode(d.name)),
        }));

      const keptIds = new Set(
        resolved.map((r) => r.id).filter((id): id is string => !!id)
      );
      const dropped = existingRows.filter((r) => !keptIds.has(r.id));

      if (dropped.length > 0) {
        // Which of these have ever been sold? Those get retired, not removed.
        const { data: used } = await supabase
          .from("order_items")
          .select("unit_code")
          .eq("product_id", productId)
          .in(
            "unit_code",
            dropped.map((d) => d.code)
          );
        const usedCodes = new Set(
          ((used as { unit_code: string | null }[]) ?? [])
            .map((u) => u.unit_code)
            .filter((c): c is string => !!c)
        );

        const toRetire = dropped.filter((d) => usedCodes.has(d.code));
        const toDelete = dropped.filter((d) => !usedCodes.has(d.code));

        if (toRetire.length) {
          const { error } = await supabase
            .from("product_units")
            .update({
              is_active: false,
              is_stock_unit: false,
              is_default_sale_unit: false,
            })
            .in(
              "id",
              toRetire.map((r) => r.id)
            );
          if (error) throw new Error(friendlyErrorMessage(error));
        }
        if (toDelete.length) {
          const { error } = await supabase
            .from("product_units")
            .delete()
            .in(
              "id",
              toDelete.map((r) => r.id)
            );
          if (error) throw new Error(friendlyErrorMessage(error));
        }
      }

      // Clear the single-row flags up front. The partial unique indexes on
      // (product_id) WHERE is_stock_unit / is_default_sale_unit would reject
      // a straight update that moves a flag from one row to another, since
      // both rows briefly hold it.
      if (existingRows.length > 0) {
        await supabase
          .from("product_units")
          .update({ is_stock_unit: false, is_default_sale_unit: false })
          .eq("product_id", productId);
      }

      for (const [index, { draft, code, id }] of resolved.entries()) {
        const payload = {
          name: draft.name,
          code,
          factor: draft.factor,
          price: draft.price ?? null,
          is_stock_unit: draft.is_stock_unit ?? false,
          is_default_sale_unit: draft.is_default_sale_unit ?? false,
          is_sellable: draft.is_sellable ?? true,
          sort_order: index,
          is_active: true,
        };

        if (id) {
          const { error } = await supabase
            .from("product_units")
            .update(payload)
            .eq("id", id);
          if (error) throw new Error(friendlyErrorMessage(error));
        } else {
          const { error } = await supabase.from("product_units").insert({
            ...payload,
            org_id: orgId,
            product_id: productId,
          });
          if (error) throw new Error(friendlyErrorMessage(error));
        }
      }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: productUnitKeys.byProduct(variables.productId),
      });
      queryClient.invalidateQueries({ queryKey: productUnitKeys.all });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    },
  });
}
