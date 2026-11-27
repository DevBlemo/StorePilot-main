"use client";

import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { searchProducts } from "@/lib/products/search";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { StockTake, StockTakeItem } from "@/types/database";

export const stockTakeKeys = {
  all: ["stock_takes"] as const,
  list: (branchId: string | null) =>
    [...stockTakeKeys.all, "list", branchId ?? "all"] as const,
  detail: (id: string) => [...stockTakeKeys.all, "detail", id] as const,
};

export type StockTakeWithBranch = StockTake & {
  branches: { name: string } | null;
  created_by_profile: { first_name: string; last_name: string } | null;
};

export type StockTakeDetail = StockTake & {
  branches: { id: string; name: string } | null;
  items: (StockTakeItem & {
    products: {
      name: string;
     
      unit: string;
    } | null;
  })[];
};

export function useStockTakes() {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);
  return useQuery({
    enabled: !!orgId,
    queryKey: stockTakeKeys.list(branch?.id ?? null),
    queryFn: async () => {
      let q = supabase
        .from("stock_takes")
        .select(
          "*, branches(name), created_by_profile:profiles!stock_takes_created_by_fkey(first_name, last_name)"
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (branch) q = q.eq("branch_id", branch.id);
      const { data, error } = await q;
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as StockTakeWithBranch[];
    },
  });
}

export type StockTakeCatalogueMatch = {
  id: string;
  name: string;
 
  unit: string;
};

/**
 * Search the branch catalogue for products to add to a draft stocktake.
 * Scoped to the stocktake's own branch (not the auth store's current branch)
 * so counting stays correct even if the user switches branches mid-count.
 */
export function useStockTakeCatalogueSearch(
  branchId: string | undefined,
  term: string
) {
  const supabase = useSupabase();
  // Waits for a pause in typing (it was a request per keystroke), and keeps
  // the last results on screen meanwhile instead of flashing empty.
  const trimmed = useDebouncedValue(term.trim(), 200);
  const query = useQuery({
    enabled: !!branchId && trimmed.length >= 2,
    queryKey: [...stockTakeKeys.all, "catalogue", branchId ?? "", trimmed],
    queryFn: async () => {
      // The server is asked for the longest word — the most selective — and
      // every word is then checked in the browser, so "cola 500" works
      // (an ILIKE on the whole phrase needed it as one exact substring).
      // PostgREST .or() filters are comma-delimited with reserved parens and
      // wildcards — strip them so a pasted term can't break the filter.
      const longest = trimmed
        .split(/\s+/)
        .sort((a, b) => b.length - a.length)[0]
        .replace(/[,()%*]/g, "")
        .trim();
      if (!longest) return [];
      const { data, error } = await supabase
        .from("products")
        .select("id, name, unit")
        .eq("branch_id", branchId!)
        .eq("is_active", true)
        .ilike("name", `%${longest}%`)
        .limit(100);
      if (error) throw new Error(friendlyErrorMessage(error));
      return (searchProducts(
        data as StockTakeCatalogueMatch[],
        trimmed
      ) as StockTakeCatalogueMatch[]).slice(0, 20);
    },
    placeholderData: keepPreviousData,
  });
  return query;
}

export function useStockTake(id: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!id,
    queryKey: stockTakeKeys.detail(id ?? ""),
    queryFn: async () => {
      const [parent, items] = await Promise.all([
        supabase
          .from("stock_takes")
          .select("*, branches(id, name)")
          .eq("id", id!)
          .single(),
        supabase
          .from("stock_take_items")
          .select("*, products(name, unit)")
          .eq("stock_take_id", id!)
          .order("created_at"),
      ]);
      if (parent.error) throw parent.error;
      if (items.error) throw items.error;
      return {
        ...(parent.data as StockTake),
        items: items.data,
      } as unknown as StockTakeDetail;
    },
    staleTime: 0,
  });
}
