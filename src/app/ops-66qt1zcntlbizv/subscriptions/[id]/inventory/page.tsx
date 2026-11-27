import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { loadTenantViewerContext } from "@/lib/admin/tenant-viewer";
import {
  formatStock,
  formatStockDetail,
  formatQtyWithUnit,
} from "@/lib/units";
import {
  stockStatusOf,
  stockStatusVariant,
  STOCK_STATUS_LABELS,
} from "@/lib/inventory/stock-status";
import type { ProductUnit } from "@/types/database";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { SessionRequired } from "@/components/admin/session-required";

/**
 * Stock as it stands, plus how it got there.
 *
 * Levels alone answer "how much is on the shelf"; most support questions are
 * really "why is it that number", so the recent adjustments sit beside them.
 * Read-only on purpose — correcting a count is a stocktake, with a reason and
 * a person attached, not something to nudge from an admin console.
 */

const PAGE_SIZE = 100;

type StockRow = {
  id: string;
  product_id: string;
  quantity: number;
  reorder_point: number | null;
  updated_at: string | null;
  products: {
    name: string;
    cost_price: number;
    /** Base unit — what `quantity` is counted in, always. */
    unit: string;
  } | null;
  branches: { name: string } | null;
};

type AdjustmentRow = {
  id: string;
  quantity_change: number;
  reason: string;
  notes: string | null;
  created_at: string;
  /** Pack the movement was entered in; null for base-unit movements. */
  unit_name: string | null;
  unit_factor: number | null;
  products: { name: string; unit: string } | null;
};

export default async function OrgInventoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await loadTenantViewerContext(id);

  // Pack sizes come along for the ride so admin reads the same figure the
  // shop does. A pharmacy support ticket says "we have four boxes left", not
  // "sixteen" — without this the console and the tenant are quoting different
  // numbers for the same shelf.
  const [levels, adjustments, packUnits] = ctx.sessionActive
    ? await Promise.all([
        ctx.supabase
          .from("inventory")
          .select(
            "id, product_id, quantity, reorder_point, updated_at, products:product_id (name, cost_price, unit), branches:branch_id (name)"
          )
          .eq("org_id", ctx.orgId)
          .order("quantity", { ascending: true })
          .limit(PAGE_SIZE),
        ctx.supabase
          .from("stock_adjustments")
          .select(
            "id, quantity_change, reason, notes, created_at, unit_name, unit_factor, products:product_id (name, unit)"
          )
          .eq("org_id", ctx.orgId)
          .order("created_at", { ascending: false })
          .limit(40),
        ctx.supabase
          .from("product_units")
          .select("*")
          .eq("org_id", ctx.orgId)
          .eq("is_active", true),
      ])
    : [{ data: null }, { data: null }, { data: null }];

  const rows = (levels.data as unknown as StockRow[] | null) ?? [];
  const moves = (adjustments.data as unknown as AdjustmentRow[] | null) ?? [];

  const unitsByProduct = new Map<string, ProductUnit[]>();
  for (const u of ((packUnits.data as unknown as ProductUnit[] | null) ?? [])) {
    const list = unitsByProduct.get(u.product_id);
    if (list) list.push(u);
    else unitsByProduct.set(u.product_id, [u]);
  }

  // Valued at cost, which is what the stock is worth to the business rather
  // than what it would fetch — the figure that belongs next to their books.
  const stockValue = rows.reduce(
    (sum, r) => sum + Number(r.quantity ?? 0) * Number(r.products?.cost_price ?? 0),
    0
  );
  // Counted with the same helper the tenant's Inventory cards use, so a
  // support call comparing the two screens gets the same three numbers.
  const statusCounts = rows.reduce(
    (acc, r) => {
      acc[stockStatusOf(Number(r.quantity), Number(r.reorder_point ?? 0))] += 1;
      return acc;
    },
    { in_stock: 0, low_stock: 0, out_of_stock: 0 }
  );

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={ctx.subscriptionId}
        orgName={ctx.orgName}
        orgSlug={ctx.orgSlug}
        active="inventory"
        sessionActive={ctx.sessionActive}
      />

      {!ctx.sessionActive ? (
        <SessionRequired subscriptionId={ctx.subscriptionId} subject="stock records" />
      ) : (
        <>
          {/* The same five figures the tenant sees on their own Inventory
              page, split In/Low/Out rather than one combined "below reorder"
              — support and shop need to be reading the same dashboard. */}
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Tracked lines" value={rows.length.toLocaleString()} />
            <Stat
              label="Stock value (at cost)"
              value={stockValue.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            />
            <Stat label="In stock" value={statusCounts.in_stock.toLocaleString()} />
            <Stat
              label="Low stock"
              value={statusCounts.low_stock.toLocaleString()}
              tone={statusCounts.low_stock > 0 ? "warn" : undefined}
            />
            <Stat
              label="Out of stock"
              value={statusCounts.out_of_stock.toLocaleString()}
              tone={statusCounts.out_of_stock > 0 ? "warn" : undefined}
            />
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Stock levels</CardTitle>
              <p className="text-xs text-muted-foreground">
                Lowest first — the end that needs attention. Up to {PAGE_SIZE}{" "}
                lines.
              </p>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-2xl text-sm">
                  <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">Product</th>
                      <th className="px-4 py-2 font-medium">Branch</th>
                      <th className="px-4 py-2 text-right font-medium">On hand</th>
                      <th className="px-4 py-2 text-right font-medium">Base units</th>
                      <th className="px-4 py-2 text-right font-medium">Reorder at</th>
                      <th className="px-4 py-2 font-medium">Status</th>
                      <th className="px-4 py-2 font-medium">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-muted-foreground">
                          No stock records.
                        </td>
                      </tr>
                    )}
                    {rows.map((r) => {
                      const baseUnit = r.products?.unit ?? "unit";
                      const packs = unitsByProduct.get(r.product_id);
                      const qty = Number(r.quantity);
                      const status = stockStatusOf(
                        qty,
                        Number(r.reorder_point ?? 0)
                      );
                      // "On hand" reads in the shop's own unit; the raw base
                      // figure keeps its own column so nothing is lost.
                      const onHand = formatStock(qty, { unit: baseUnit }, packs);
                      const packDetail = formatStockDetail(
                        qty,
                        { unit: baseUnit },
                        packs
                      );
                      return (
                        <tr key={r.id} className="hover:bg-accent/20">
                          <td className="px-4 py-2">
                            <span className="font-medium">
                              {r.products?.name ?? "(deleted product)"}
                            </span>
                            {packs && packs.length > 0 && (
                              <div className="text-[10px] text-muted-foreground">
                                {packs
                                  .map(
                                    (u) =>
                                      `1 ${u.name} = ${Number(u.factor)} ${baseUnit}`
                                  )
                                  .join(" · ")}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2 text-xs">
                            {r.branches?.name ?? (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums">
                            {onHand}
                          </td>
                          <td className="px-4 py-2 text-right text-xs tabular-nums text-muted-foreground">
                            {packDetail ?? `${qty.toLocaleString()} ${baseUnit}`}
                          </td>
                          <td className="px-4 py-2 text-right text-xs tabular-nums text-muted-foreground">
                            {r.reorder_point ?? "—"}
                          </td>
                          <td className="px-4 py-2">
                            <Badge variant={stockStatusVariant(status)}>
                              {STOCK_STATUS_LABELS[status]}
                            </Badge>
                          </td>
                          <td className="px-4 py-2 text-xs text-muted-foreground">
                            {r.updated_at
                              ? new Date(r.updated_at).toLocaleDateString()
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Recent stock movements</CardTitle>
              <p className="text-xs text-muted-foreground">
                Why the numbers above changed. Last 40.
              </p>
            </CardHeader>
            <CardContent className="p-0">
              {moves.length === 0 ? (
                <p className="px-6 pb-6 text-sm text-muted-foreground">
                  No movements recorded.
                </p>
              ) : (
                <ul className="divide-y">
                  {moves.map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm">
                          <span className="font-medium">
                            {m.products?.name ?? "(deleted product)"}
                          </span>{" "}
                          <span
                            className={
                              Number(m.quantity_change) < 0
                                ? "text-muted-foreground"
                                : "font-medium text-success"
                            }
                          >
                            {Number(m.quantity_change) > 0 ? "+" : ""}
                            {Number(m.quantity_change).toLocaleString()}{" "}
                            {m.products?.unit ?? ""}
                          </span>
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {m.reason.replace(/_/g, " ")}
                          {/* quantity_change above is always base units. When
                              the movement was entered by the box, say so —
                              otherwise a one-box sale shows as an
                              unexplained -4 in the support console. */}
                          {m.unit_name && Number(m.unit_factor ?? 1) > 1
                            ? ` · ${formatQtyWithUnit(
                              Math.abs(Number(m.quantity_change)) /
                              Number(m.unit_factor),
                              m.unit_name,
                              m.unit_name
                            )}`
                            : ""}
                          {m.notes ? ` · ${m.notes}` : ""}
                        </p>
                      </div>
                      <time className="shrink-0 text-[11px] text-muted-foreground">
                        {new Date(m.created_at).toLocaleString()}
                      </time>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "warn";
}) {
  return (
    <Card className={tone === "warn" ? "border-warning/30" : undefined}>
      <CardContent className="p-4">
        <p className="type-label text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}
