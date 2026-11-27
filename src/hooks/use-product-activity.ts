"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { movementKindOf, orderRefOf, type MovementKind } from "@/lib/stock-movement/kinds";

/**
 * Everything the Product Details page shows about one product, read from
 * the same records the Inventory, Sales and Stock movement pages use. No
 * figure here is stored separately.
 */

// ─── Stock now ───────────────────────────────────────────────────────────────

export type ProductStock = {
  /** False when the product has no stock record yet. */
  tracked: boolean;
  quantity: number;
  reorderPoint: number;
};

export function useProductStock(productId: string) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: ["product-activity", productId, "stock"],
    queryFn: async (): Promise<ProductStock> => {
      const { data, error } = await supabase
        .from("inventory")
        .select("quantity, reorder_point")
        .eq("product_id", productId)
        .is("variant_id", null);
      if (error) throw new Error(friendlyErrorMessage(error));
      const rows = data ?? [];
      return {
        tracked: rows.length > 0,
        quantity: rows.reduce((s, r) => s + Number(r.quantity), 0),
        reorderPoint: rows.reduce((m, r) => Math.max(m, Number(r.reorder_point ?? 0)), 0),
      };
    },
  });
}

// ─── Stock movements ─────────────────────────────────────────────────────────

export type ProductMovement = {
  id: string;
  at: string;
  recordedAt: string;
  kind: MovementKind;
  quantity: number;
  before: number;
  after: number;
  who: string | null;
  notes: string | null;
  orderId: string | null;
  orderRef: string | null;
};

const name = (p: { first_name?: string | null; last_name?: string | null } | null | undefined) =>
  p ? `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || null : null;

/**
 * Every stock movement of the product, newest first, with the stock before
 * and after each one.
 *
 * Owners and managers get the stock movement report (migration 00100), which
 * also counts stock that changed with no record, so the figures match that
 * report exactly. Anyone else, or before 00100, reads the stock records
 * directly and works the before/after back from today's stock.
 */
export function useProductMovements(productId: string, since: string, currentQty: number | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: currentQty !== undefined,
    queryKey: ["product-activity", productId, "movements", since, currentQty],
    queryFn: async (): Promise<ProductMovement[]> => {
      const today = new Date();
      const iso = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const from = iso(new Date(since));

      const report = await supabase.rpc("report_stock_movements", {
        p_branch_id: null,
        p_from: from,
        p_to: iso(today),
        p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        p_product_id: productId,
        p_limit: 1000,
      });
      if (!report.error) {
        return ((report.data ?? []) as Record<string, unknown>[]).map((r) => {
          const qty = Number(r.quantity);
          const after = Number(r.balance_after);
          return {
            id: String(r.id),
            at: String(r.occurred_at),
            recordedAt: String(r.recorded_at ?? r.occurred_at),
            kind: String(r.kind) as MovementKind,
            quantity: qty,
            before: after - qty,
            after,
            who: (r.user_name as string | null) ?? null,
            notes: (r.notes as string | null) ?? null,
            orderId: (r.order_id as string | null) ?? null,
            orderRef: orderRefOf(r.notes as string | null),
          };
        });
      }

      // Fallback: the records themselves.
      const { data, error } = await supabase
        .from("stock_adjustments")
        .select("*, profiles:adjusted_by(first_name, last_name)")
        .eq("product_id", productId)
        .is("variant_id", null)
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw new Error(friendlyErrorMessage(error));
      let after = currentQty ?? 0;
      return ((data ?? []) as Record<string, unknown>[]).map((r) => {
        const qty = Number(r.quantity_change);
        const row: ProductMovement = {
          id: String(r.id),
          at: String(r.created_at),
          recordedAt: String(r.recorded_at ?? r.created_at),
          kind: movementKindOf(String(r.reason), r.notes as string | null, qty),
          quantity: qty,
          before: after - qty,
          after,
          who: name(r.profiles as never),
          notes: (r.notes as string | null) ?? null,
          orderId: null,
          orderRef: orderRefOf(r.notes as string | null),
        };
        after -= qty;
        return row;
      });
    },
  });
}

// ─── Sales ───────────────────────────────────────────────────────────────────

export type ProductSale = {
  id: string;
  orderId: string;
  at: string;
  status: string;
  cashier: string | null;
  quantity: number;
  unitName: string | null;
  unitPrice: number;
  discount: number;
  total: number;
};

export function useProductSales(productId: string) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: ["product-activity", productId, "sales"],
    queryFn: async (): Promise<ProductSale[]> => {
      const { data, error } = await supabase
        .from("order_items")
        .select(
          "id, quantity, unit_name, unit_price, discount_amount, total_amount, orders!inner(id, created_at, status, profiles!orders_cashier_id_fkey(first_name, last_name))"
        )
        .eq("product_id", productId)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw new Error(friendlyErrorMessage(error));
      return ((data ?? []) as Record<string, unknown>[])
        .map((r) => {
          const o = r.orders as {
            id: string;
            created_at: string;
            status: string;
            profiles: { first_name: string | null; last_name: string | null } | null;
          };
          return {
            id: String(r.id),
            orderId: o.id,
            at: o.created_at,
            status: o.status,
            cashier: name(o.profiles),
            quantity: Number(r.quantity),
            unitName: (r.unit_name as string | null) ?? null,
            unitPrice: Number(r.unit_price),
            discount: Number(r.discount_amount ?? 0),
            total: Number(r.total_amount),
          };
        })
        .sort((a, b) => b.at.localeCompare(a.at));
    },
  });
}

// ─── Changes to the product itself ───────────────────────────────────────────

export type ProductChange = {
  id: string;
  at: string;
  who: string | null;
  action: "create" | "update" | "delete";
  changes: { field: string; before: unknown; after: unknown }[];
};

const WATCHED = ["name", "base_price", "cost_price", "category_id", "unit", "is_active", "track_inventory", "tax_rate"];

/**
 * When the product was created and how its details changed, from the
 * activity trail. Readable by owners and managers only; empty for others.
 */
export function useProductChanges(productId: string) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: ["product-activity", productId, "changes"],
    queryFn: async (): Promise<ProductChange[]> => {
      const { data, error } = await supabase
        .from("audit_logs")
        .select("id, action, created_at, old_values, new_values, profiles:user_id(first_name, last_name)")
        .eq("entity_type", "products")
        .eq("entity_id", productId)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) return [];
      return ((data ?? []) as Record<string, unknown>[])
        .map((r) => {
          const oldV = (r.old_values ?? {}) as Record<string, unknown>;
          const newV = (r.new_values ?? {}) as Record<string, unknown>;
          const action = String(r.action) as ProductChange["action"];
          const changes =
            action === "update"
              ? WATCHED.filter((f) => JSON.stringify(oldV[f] ?? null) !== JSON.stringify(newV[f] ?? null)).map(
                  (f) => ({ field: f, before: oldV[f], after: newV[f] })
                )
              : [];
          return {
            id: String(r.id),
            at: String(r.created_at),
            who: name(r.profiles as never),
            action,
            changes,
          };
        })
        // Edits that touched nothing an owner cares about (updated_at, stock
        // counters) are left out.
        .filter((c) => c.action !== "update" || c.changes.length > 0);
    },
  });
}
