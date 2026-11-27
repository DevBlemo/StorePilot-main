"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Loader2, Warehouse } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { downloadCsv, toCsv } from "@/lib/utils/csv";

/**
 * A missing cost or price is null, never 0: a product with no cost price
 * would otherwise add nothing to cost value and its whole selling price to
 * "potential profit". Such rows are flagged and left out of those totals,
 * and the page says how many and links to where they can be fixed.
 */
type ValuationRow = {
  product_id: string;
  product_name: string;
  unit: string;
  quantity: number;
  cost_price: number | null;
  base_price: number | null;
  cost_value: number | null;
  retail_value: number | null;
  potential_profit: number | null;
};

/** Stock below zero is a counting gap; it is worth nothing, not less than nothing. */
function values(qty: number, cost: number | null, price: number | null) {
  const q = Math.max(0, qty);
  return {
    cost_value: cost === null ? null : q * cost,
    retail_value: price === null ? null : q * price,
    potential_profit: cost === null || price === null ? null : q * (price - cost),
  };
}

export function InventoryValuationReportClient() {
  const supabase = useSupabase();
  const branch = useAuthStore((s) => s.currentBranch);
  const orgId = useAuthStore((s) => s.organisation?.id);

  const { data: rows, isLoading } = useQuery({
    enabled: !!orgId,
    queryKey: ["valuation", branch?.id ?? "all"],
    queryFn: async () => {
      // Inner join + is_active filter: archived products must not carry
      // value into the valuation. Their stock is zeroed on archive anyway,
      // but a stale row would still list at zero and pad the line count.
      let q = supabase
        .from("inventory")
        .select("*, products!inner(id, name, unit, base_price, cost_price)")
        .eq("products.is_active", true);
      if (branch) q = q.eq("branch_id", branch.id);
      const { data, error } = await q;
      if (error) throw error;

      // Aggregate by product across branches when no specific branch.
      const byProduct = new Map<string, ValuationRow>();
      for (const row of data as Array<{
        product_id: string;
        quantity: number;
        products: {
          id: string;
          name: string;
          unit: string;
          base_price: number;
          cost_price: number;
        } | null;
      }>) {
        if (!row.products) continue;
        const key = row.product_id;
        const existing = byProduct.get(key);
        const cost = Number(row.products.cost_price) > 0 ? Number(row.products.cost_price) : null;
        const retail = Number(row.products.base_price) > 0 ? Number(row.products.base_price) : null;
        if (existing) {
          existing.quantity += Number(row.quantity);
        } else {
          byProduct.set(key, {
            product_id: row.product_id,
            product_name: row.products.name,
            unit: row.products.unit,
            quantity: Number(row.quantity),
            cost_price: cost,
            base_price: retail,
            cost_value: null,
            retail_value: null,
            potential_profit: null,
          });
        }
      }
      // Values from the summed quantity, so one branch's negative count
      // can't cancel another branch's real stock.
      for (const r of byProduct.values()) Object.assign(r, values(r.quantity, r.cost_price, r.base_price));
      return Array.from(byProduct.values()).sort(
        (a, b) => (b.retail_value ?? 0) - (a.retail_value ?? 0)
      );
    },
  });

  const totals = useMemo(() => {
    const t = {
      quantity: 0,
      cost_value: 0,
      retail_value: 0,
      potential_profit: 0,
      noCost: 0,
      noPrice: 0,
      negative: 0,
    };
    for (const r of rows ?? []) {
      t.quantity += Math.max(0, r.quantity);
      if (r.quantity < 0) t.negative += 1;
      const inStock = r.quantity > 0;
      if (r.cost_value === null) {
        if (inStock) t.noCost += 1;
      } else t.cost_value += r.cost_value;
      if (r.retail_value === null) {
        if (inStock) t.noPrice += 1;
      } else t.retail_value += r.retail_value;
      if (r.potential_profit !== null) t.potential_profit += r.potential_profit;
    }
    return t;
  }, [rows]);

  function handleExport() {
    if (!rows?.length) return;
    const csv = toCsv(
      rows.map((r) => ({
        product: r.product_name,
        unit: r.unit,
        quantity: r.quantity,
        cost_price: r.cost_price?.toFixed(2) ?? "Not set",
        base_price: r.base_price?.toFixed(2) ?? "Not set",
        cost_value: r.cost_value?.toFixed(2) ?? "",
        retail_value: r.retail_value?.toFixed(2) ?? "",
        potential_profit: r.potential_profit?.toFixed(2) ?? "",
      })),
      [
        { key: "product", header: "Product" },
        { key: "unit", header: "Unit" },
        { key: "quantity", header: "Quantity" },
        { key: "cost_price", header: "Cost price" },
        { key: "base_price", header: "Selling price" },
        { key: "cost_value", header: "Cost value" },
        { key: "retail_value", header: "Retail value" },
        { key: "potential_profit", header: "Potential profit" },
      ]
    );
    downloadCsv(`inventory-valuation-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/reports">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold sm:text-2xl">Stock value</h1>
            <p className="text-sm text-muted-foreground">
              Cost and retail value of stock {branch ? `at ${branch.name}` : "across all branches"}.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleExport}
          disabled={!rows?.length}
        >
          <Download className="mr-2 h-4 w-4" />
          Export CSV
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !rows || rows.length === 0 ? (
        <EmptyState
          icon={<Warehouse />}
          title="No inventory tracked"
        />
      ) : (
        <>
          {(totals.noCost > 0 || totals.noPrice > 0 || totals.negative > 0) && (
            <div className="space-y-1 rounded-lg border border-warning/30 bg-warning-subtle p-3 text-sm">
              <p className="font-semibold">Some stock can&apos;t be valued yet</p>
              {totals.noCost > 0 && (
                <p className="text-muted-foreground">
                  {totals.noCost} {totals.noCost === 1 ? "product has" : "products have"} stock but no cost price, so{" "}
                  {totals.noCost === 1 ? "it is" : "they are"} left out of cost value and potential profit.{" "}
                  <Link href="/products?cost=missing" className="font-medium text-foreground underline">
                    Add cost prices
                  </Link>
                </p>
              )}
              {totals.noPrice > 0 && (
                <p className="text-muted-foreground">
                  {totals.noPrice} {totals.noPrice === 1 ? "product has" : "products have"} stock but no selling price, so{" "}
                  {totals.noPrice === 1 ? "it is" : "they are"} left out of retail value and potential profit.{" "}
                  <Link href="/products?issue=no_price" className="font-medium text-foreground underline">
                    Add selling prices
                  </Link>
                </p>
              )}
              {totals.negative > 0 && (
                <p className="text-muted-foreground">
                  {totals.negative} {totals.negative === 1 ? "product shows" : "products show"} stock below zero, counted
                  as none. A stock count will correct {totals.negative === 1 ? "it" : "them"}.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <SummaryCard label="Units in stock" value={totals.quantity.toLocaleString()} />
            <SummaryCard
              label={totals.noCost ? "Cost value (known costs)" : "Cost value"}
              value={`GH₵ ${totals.cost_value.toFixed(2)}`}
            />
            <SummaryCard
              label="Retail value"
              value={`GH₵ ${totals.retail_value.toFixed(2)}`}
            />
            <SummaryCard
              label={totals.noCost || totals.noPrice ? "Potential profit (fully priced)" : "Potential profit"}
              value={`GH₵ ${totals.potential_profit.toFixed(2)}`}
            />
          </div>

          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full min-w-[44rem] text-sm">
                <thead className="bg-muted/40 text-xs">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Product</th>
                    <th className="text-right px-3 py-2 font-medium">Qty</th>
                    <th className="text-right px-3 py-2 font-medium">Cost</th>
                    <th className="text-right px-3 py-2 font-medium">Retail</th>
                    <th className="text-right px-3 py-2 font-medium">Cost value</th>
                    <th className="text-right px-3 py-2 font-medium">Retail value</th>
                    <th className="text-right px-3 py-2 font-medium">Potential profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.product_id}>
                      <td className="px-4 py-2">
                        <div className="min-w-[10rem] font-medium break-words">{r.product_name}</div>
                      </td>
                      <td className={`text-right px-3 py-2 tabular-nums ${r.quantity < 0 ? "text-warning" : ""}`}>
                        {r.quantity}
                        <span className="text-muted-foreground"> {r.unit}</span>
                      </td>
                      <td className="text-right px-3 py-2 tabular-nums">
                        <Money value={r.cost_price} missing="No cost" />
                      </td>
                      <td className="text-right px-3 py-2 tabular-nums">
                        <Money value={r.base_price} missing="No price" />
                      </td>
                      <td className="text-right px-3 py-2 tabular-nums">
                        <Money value={r.cost_value} />
                      </td>
                      <td className="text-right px-3 py-2 tabular-nums">
                        <Money value={r.retail_value} />
                      </td>
                      <td className="text-right px-3 py-2 tabular-nums">
                        <Money value={r.potential_profit} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t bg-muted/40 font-semibold">
                    <td className="px-4 py-2">Totals</td>
                    <td className="text-right px-3 py-2 tabular-nums">
                      {totals.quantity}
                    </td>
                    <td colSpan={2}></td>
                    <td className="text-right px-3 py-2 tabular-nums">
                      {totals.cost_value.toFixed(2)}
                    </td>
                    <td className="text-right px-3 py-2 tabular-nums">
                      {totals.retail_value.toFixed(2)}
                    </td>
                    <td className="text-right px-3 py-2 tabular-nums">
                      {totals.potential_profit.toFixed(2)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4 sm:p-6">
        <p className="type-label text-muted-foreground">{label}</p>
        <p className="mt-1 text-xl font-semibold tracking-tight break-words sm:text-2xl">{value}</p>
      </CardContent>
    </Card>
  );
}

/** A figure, or a clear "not known" in place of a misleading 0.00. */
function Money({ value, missing }: { value: number | null; missing?: string }) {
  if (value !== null) return <>{value.toFixed(2)}</>;
  return missing ? (
    <span className="rounded bg-warning-subtle px-1.5 py-0.5 text-[11px] font-medium text-warning">{missing}</span>
  ) : (
    <span className="text-xs text-muted-foreground" title="Left out of the totals: missing cost or price">
      Not counted
    </span>
  );
}
