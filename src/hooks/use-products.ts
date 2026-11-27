"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { createProductAction, type DuplicateCheck } from "@/lib/products/actions";
import { productNameKey } from "@/lib/products/identity";
import { checkProductUsage } from "@/lib/products/deletion";
import { searchProducts } from "@/lib/products/search";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type {
  Product,
  ProductDisplayShape,
  ProductVariant,
} from "@/types/database";

// ─── Query keys ──────────────────────────────────────────────────────────────

export const productKeys = {
  all: ["products"] as const,
  list: (branchId: string | null, filters?: ProductFilters) =>
    [...productKeys.all, "list", branchId ?? "no-branch", filters ?? {}] as const,
  detail: (id: string) => [...productKeys.all, "detail", id] as const,
};

// ─── Types ───────────────────────────────────────────────────────────────────

export type ProductFilters = {
  search?: string;
  category_id?: string | null;
  is_active?: boolean;
};

/** Product with joined category name — returned by list queries */
export type ProductWithCategory = Product & {
  categories: { name: string } | null;
};

/**
 * Thrown by useCreateProduct when the name belongs to a product that is
 * already there. Carries the matches so the form can offer what to do with
 * them instead of a dead-end error.
 */
export class DuplicateProductError extends Error {
  constructor(message: string, readonly check: DuplicateCheck) {
    super(message);
    this.name = "DuplicateProductError";
  }
}

export type ProductInsert = {
  /** Create only: products the user confirmed are different (see the action). */
  confirmed_distinct_from?: string[];
  name: string;
  description?: string;
  category_id?: string | null;
  base_price: number;
  cost_price?: number;
  tax_rate?: number;
  unit?: string;
  image_url?: string | null;
  display_color?: string | null;
  display_shape?: ProductDisplayShape | null;
  track_inventory?: boolean;
  track_expiry?: boolean;
  is_favorite?: boolean;
  metadata?: Record<string, unknown>;
  /** Create-only: opening stock + low-stock threshold for the branch. */
  initial_quantity?: number;
  reorder_point?: number;
};

export type ProductUpdate = Partial<
  Omit<ProductInsert, "initial_quantity" | "reorder_point">
> & {
  is_active?: boolean;
};

export type VariantDraft = {
  /** Existing variant id when editing; absent for new rows. */
  id?: string;
  name: string;
  price_adjustment: number;
  is_active?: boolean;
};

// ─── Hooks ───────────────────────────────────────────────────────────────────

/**
 * Fetch products for the current tenant + active branch.
 *
 * Products are branch-scoped since migration 00041 — each branch has
 * its own catalogue (existing products were duplicated across branches
 * during the migration). We scope every list query to `currentBranch`
 * from the auth store so the UI naturally shows just what's available
 * at the till the user is operating.
 *
 * RLS additionally scopes by org. Disabled when no branch is selected
 * (rare — only happens during initial signup before the first branch
 * row appears).
 */
/** One ranking function per distinct query string (see useProducts). */
const selectors = new Map<string, (rows: ProductWithCategory[]) => ProductWithCategory[]>();
function selectFor(search: string) {
  let fn = selectors.get(search);
  if (!fn) {
    fn = (rows) => searchProducts(rows, search) as ProductWithCategory[];
    if (selectors.size > 200) selectors.clear();
    selectors.set(search, fn);
  }
  return fn;
}

export function useProducts(filters?: ProductFilters) {
  const supabase = useSupabase();
  const branchId = useAuthStore((s) => s.currentBranch?.id ?? null);

  // `search` is deliberately NOT part of the query key or the server query.
  //
  // It used to be both: the key varied per keystroke and the query ran
  // `textSearch('search_vector', …)`. That was wrong twice over. Matching a
  // tsvector is whole-lexeme, so "bedsh" matched none of the 74 bedsheets in
  // the catalogue — nothing was found until a whole word had been typed. And
  // keying on the search string meant a fresh network round-trip, and a fresh
  // cache entry, for every character.
  //
  // Filtering now happens in `select` against the branch's catalogue, which
  // is fetched once per (branch, category, status). Typing costs no network
  // at all, results are substring-accurate, and the POS terminal — which
  // passes its search box straight through with no debounce — gets both fixes
  // without a change at the call site.
  const search = filters?.search ?? "";
  const serverFilters: ProductFilters = {
    category_id: filters?.category_id,
    is_active: filters?.is_active,
  };

  return useQuery({
    enabled: !!branchId,
    queryKey: productKeys.list(branchId, serverFilters),
    queryFn: async () => {
      const build = () => {
        let query = supabase
          .from("products")
          .select("*, categories(name)")
          .eq("branch_id", branchId!)
          // id breaks created_at ties so pages never overlap or skip.
          .order("created_at", { ascending: false })
          .order("id", { ascending: true });

        // Filter by active status (default: show active only)
        if (serverFilters.is_active !== undefined) {
          query = query.eq("is_active", serverFilters.is_active);
        } else {
          query = query.eq("is_active", true);
        }

        // Filter by category
        if (serverFilters.category_id) {
          query = query.eq("category_id", serverFilters.category_id);
        }
        return query;
      };

      // Paged: a single request stops at the API's 1,000-row cap, and every
      // product past it would be unfindable by search.
      try {
        return await fetchAll<ProductWithCategory>(build);
      } catch (error) {
        throw new Error(friendlyErrorMessage(error));
      }
    },
    // Stable per search string, so react-query only re-ranks when the
    // catalogue or the query actually changes — not on every render.
    select: selectFor(search),
  });
}

/** Fetch a single product by ID */
export function useProduct(id: string) {
  const supabase = useSupabase();

  return useQuery({
    queryKey: productKeys.detail(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("*, categories(name)")
        .eq("id", id)
        .single();

      if (error) throw new Error(friendlyErrorMessage(error));
      return data as ProductWithCategory;
    },
    enabled: !!id,
  });
}

/**
 * Create a new product.
 *
 * Routes through the server action so the products.count capability quota
 * gets enforced server-side (and the QuotaExceededError surfaces as a
 * user-friendly "upgrade your plan" message rather than a generic insert
 * failure). Org scoping is read from the session inside the action — we
 * no longer trust the client-provided org_id.
 *
 * branch_id is now required (migration 00041); we pull it from the auth
 * store's `currentBranch`. If the user has no branch selected the
 * mutation rejects synchronously.
 */
export function useCreateProduct() {
  const queryClient = useQueryClient();
  const branchId = useAuthStore((s) => s.currentBranch?.id);

  return useMutation({
    mutationFn: async (input: ProductInsert) => {
      if (!branchId) throw new Error("No active branch selected");
      const result = await createProductAction({
        branch_id: branchId,
        name: input.name,
        description: input.description ?? null,
        category_id: input.category_id ?? null,
        base_price: input.base_price,
        cost_price: input.cost_price,
        tax_rate: input.tax_rate,
        unit: input.unit,
        image_url: input.image_url ?? null,
        display_color: input.display_color ?? null,
        display_shape: input.display_shape ?? null,
        track_inventory: input.track_inventory,
        track_expiry: input.track_expiry,
        is_favorite: input.is_favorite,
        metadata: input.metadata,
        initial_quantity: input.initial_quantity,
        reorder_point: input.reorder_point,
        confirmed_distinct_from: input.confirmed_distinct_from,
      });
      if (!result.ok) {
        if (result.duplicate) throw new DuplicateProductError(result.error, result.duplicate);
        throw new Error(result.error);
      }
      return result.product as ProductWithCategory;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productKeys.all });
      // Opening stock lands in inventory immediately.
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    },
  });
}

// ─── Variants ────────────────────────────────────────────────────────────────

export const variantKeys = {
  all: ["variants"] as const,
  byProduct: (productId: string) =>
    [...variantKeys.all, "product", productId] as const,
};

/** All variants for a product, ordered by created_at. */
export function useProductVariants(productId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!productId,
    queryKey: variantKeys.byProduct(productId ?? ""),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("product_variants")
        .select("*")
        .eq("product_id", productId!)
        .order("created_at", { ascending: true });
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as ProductVariant[];
    },
  });
}

/**
 * Replace the full variant set for a product. Idempotent — drops any
 * variants whose ids aren't in the draft list, upserts the rest. Run after
 * the product itself is saved so we have a real product_id.
 */
export function useReplaceProductVariants() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useMutation({
    mutationFn: async ({
      productId,
      drafts,
    }: {
      productId: string;
      drafts: VariantDraft[];
    }) => {
      if (!orgId) throw new Error("No organisation selected");

      const { data: existing, error: fetchErr } = await supabase
        .from("product_variants")
        .select("id")
        .eq("product_id", productId);
      if (fetchErr) throw fetchErr;

      const existingIds = new Set(
        ((existing as { id: string }[]) ?? []).map((r) => r.id)
      );
      const keptIds = new Set(
        drafts.filter((d) => d.id).map((d) => d.id as string)
      );

      // Deletes
      const toDelete = [...existingIds].filter((id) => !keptIds.has(id));
      if (toDelete.length) {
        const { error: delErr } = await supabase
          .from("product_variants")
          .delete()
          .in("id", toDelete);
        if (delErr) throw delErr;
      }

      // Updates + inserts
      for (const d of drafts) {
        const trimmed = d.name.trim();
        if (!trimmed) continue;
        const payload = {
          name: trimmed,
          price_adjustment: d.price_adjustment,
          is_active: d.is_active ?? true,
        };
        if (d.id) {
          const { error } = await supabase
            .from("product_variants")
            .update(payload)
            .eq("id", d.id);
          if (error) throw new Error(friendlyErrorMessage(error));
        } else {
          const { error } = await supabase.from("product_variants").insert({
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
        queryKey: variantKeys.byProduct(variables.productId),
      });
      queryClient.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}

// ─── Product image upload ───────────────────────────────────────────────────

/**
 * Upload an image to the products bucket and return the public URL.
 * Path: <org_id>/<product_id>/<timestamp>-<filename>.
 *
 * Caller passes `productId = "new"` for an insert flow; we'll re-key it once
 * the product row exists. The bucket is public-read so the URL is stable.
 */
export async function uploadProductImage(opts: {
  supabase: ReturnType<typeof useSupabase>;
  orgId: string;
  productId: string;
  file: File;
}): Promise<string> {
  const { supabase, orgId, productId, file } = opts;
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${orgId}/${productId}/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage
    .from("products")
    .upload(path, file, { cacheControl: "3600", upsert: false });
  if (error) throw new Error(friendlyErrorMessage(error));

  const { data } = supabase.storage.from("products").getPublicUrl(path);
  return data.publicUrl;
}

/** Update an existing product */
export function useUpdateProduct() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      ...updates
    }: ProductUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from("products")
        .update(updates)
        .eq("id", id)
        .select("*, categories(name)")
        .single();

      if (error) throw new Error(friendlyErrorMessage(error));

      const product = data as ProductWithCategory;

      // Toggling "Track stock" ON must make the product visible to
      // Inventory — ensure its stock row exists (quantity 0 until the
      // first adjustment). The unique constraint doesn't cover NULL
      // variants, so check-then-insert rather than upsert.
      if (updates.track_inventory === true && product.branch_id) {
        const { data: existing } = await supabase
          .from("inventory")
          .select("id")
          .eq("branch_id", product.branch_id)
          .eq("product_id", product.id)
          .is("variant_id", null)
          .maybeSingle();
        if (!existing) {
          await supabase.from("inventory").insert({
            org_id: product.org_id,
            branch_id: product.branch_id,
            product_id: product.id,
            quantity: 0,
          });
        }
      }

      return product;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: productKeys.all });
      // Stock-tracking toggles create/expose inventory rows.
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.setQueryData(productKeys.detail(data.id), data);
    },
  });
}

/**
 * Ask what removing this product would do, without doing it.
 *
 * Drives the confirmation dialog's copy. The answer is deliberately NOT
 * trusted by the mutation — see useDeleteProduct.
 */
export function useProductUsage(productId: string | null) {
  const supabase = useSupabase();

  return useQuery({
    enabled: !!productId,
    queryKey: [...productKeys.all, "usage", productId ?? ""],
    // Cheap enough to re-ask each time the dialog opens, and staleness here
    // would mean showing the user the wrong outcome.
    staleTime: 0,
    gcTime: 0,
    queryFn: () => checkProductUsage(supabase, productId!),
  });
}

export type ProductDeletionOutcome = {
  mode: "deleted" | "archived";
  /** Units zeroed out on the way to archiving. */
  stockCleared: number;
  reasons: string[];
};

/**
 * Remove a product — permanently if it has never been used, otherwise by
 * archiving it.
 *
 * The usage check runs again *here*, at mutation time, rather than reusing
 * whatever the dialog was showing. A product can be sold between opening the
 * dialog and confirming it, and every FK to products cascades on delete
 * (migration 00063) — so a stale "never used" verdict would take real order
 * lines with it. Re-asking costs one round trip; getting it wrong is
 * unrecoverable.
 *
 * On the archive path any remaining stock is zeroed first, and each branch's
 * write-off is recorded as a stock adjustment before the quantity moves, so
 * a failure part-way through can never lose the count silently.
 */
export function useDeleteProduct() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);

  return useMutation({
    mutationFn: async (id: string): Promise<ProductDeletionOutcome> => {
      const usage = await checkProductUsage(supabase, id);

      if (!usage.used) {
        // Untouched: nothing downstream to cascade into.
        const { error } = await supabase.from("products").delete().eq("id", id);
        if (error) throw new Error(friendlyErrorMessage(error));
        return { mode: "deleted", stockCleared: 0, reasons: [] };
      }

      if (usage.stockOnHand !== 0) {
        if (!userId) {
          throw new Error(
            "Your session is missing some information. Please refresh the page and try again."
          );
        }

        // Per-branch: a product can hold stock in more than one inventory row.
        const { data: rows, error: invError } = await supabase
          .from("inventory")
          .select("id, org_id, branch_id, variant_id, quantity")
          .eq("product_id", id)
          .neq("quantity", 0);
        if (invError) throw new Error(friendlyErrorMessage(invError));

        for (const row of (rows ?? []) as Array<{
          id: string;
          org_id: string;
          branch_id: string;
          variant_id: string | null;
          quantity: number;
        }>) {
          // Audit row first — if this fails we abort with the stock still
          // counted, which is recoverable. The reverse is not.
          const { error: adjError } = await supabase
            .from("stock_adjustments")
            .insert({
              org_id: row.org_id,
              branch_id: row.branch_id,
              product_id: id,
              variant_id: row.variant_id,
              adjusted_by: userId,
              quantity_change: -Number(row.quantity),
              reason: "other",
              notes: "Stock cleared automatically when the product was archived",
            });
          if (adjError) throw new Error(friendlyErrorMessage(adjError));

          const { error: zeroError } = await supabase
            .from("inventory")
            .update({ quantity: 0 })
            .eq("id", row.id);
          if (zeroError) throw new Error(friendlyErrorMessage(zeroError));
        }
      }

      const { error } = await supabase
        .from("products")
        .update({ is_active: false })
        .eq("id", id);
      if (error) throw new Error(friendlyErrorMessage(error));

      return {
        mode: "archived",
        stockCleared: usage.stockOnHand,
        reasons: usage.reasons,
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productKeys.all });
      // Archiving hides the product from stock screens and may have zeroed
      // its quantity; a hard delete removes the inventory row outright.
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    },
  });
}

/** Bring an archived product back into the active catalogue. */
export function useRestoreProduct() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      // A product with the same name may have been added while this one was
      // removed. Name it rather than leave the database's refusal to explain.
      const { data: product } = await supabase
        .from("products")
        .select("name, org_id, branch_id")
        .eq("id", id)
        .maybeSingle();
      if (product) {
        const { data: taken } = await supabase
          .from("products")
          .select("name")
          .eq("org_id", product.org_id)
          .eq("branch_id", product.branch_id)
          .eq("name_key", productNameKey(product.name))
          .eq("is_active", true)
          .neq("id", id)
          .limit(1)
          .maybeSingle();
        if (taken) {
          throw new Error(
            `"${taken.name}" is already in your products. Rename one of them before restoring this one.`
          );
        }
      }

      const { error } = await supabase
        .from("products")
        .update({ is_active: true })
        .eq("id", id);
      if (error) throw new Error(friendlyErrorMessage(error));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productKeys.all });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    },
  });
}
