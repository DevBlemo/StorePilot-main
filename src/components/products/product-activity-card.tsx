"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  useProductChanges,
  useProductMovements,
  useProductSales,
  type ProductChange,
  type ProductMovement,
  type ProductSale,
} from "@/hooks/use-product-activity";
import { useCategories } from "@/hooks/use-categories";
import { KIND_LABEL, KIND_TONE, type MovementKind } from "@/lib/stock-movement/kinds";
import { formatQty } from "@/lib/units";
import { cn } from "@/lib/utils/cn";

/**
 * Everything that happened to one product, in three views:
 *   Timeline  stock movements, sales and changes to the product, newest first
 *   Stock     each movement with the stock before and after it
 *   Sales     each sale of it, with quantity, price and who sold it
 * All read from the existing records (see hooks/use-product-activity.ts).
 */

type Tab = "timeline" | "stock" | "sales";
type StockFilter = "all" | "in" | "out" | "manual";

const PAGE = 12;

/** Movements an owner thinks of as "changed by hand", not by a sale. */
const MANUAL: MovementKind[] = [
  "received", "customer_return", "damage", "theft", "count_short", "count_over",
  "entry_mistake", "cleared", "other", "transfer_in", "transfer_out",
  "production_in", "production_out", "unrecorded",
];

const money = (n: number) =>
  `GH₵ ${n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const signed = (n: number) => (n > 0 ? `+${formatQty(n)}` : n < 0 ? `−${formatQty(-n)}` : "0");

export function ProductActivityCard({
  productId,
  createdAt,
  currentQty,
  tracked,
}: {
  productId: string;
  createdAt: string;
  currentQty: number | undefined;
  tracked: boolean;
}) {
  const [tab, setTab] = useState<Tab>("timeline");
  const [shown, setShown] = useState(PAGE);
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");

  const movements = useProductMovements(productId, createdAt, tracked ? currentQty : 0);
  const sales = useProductSales(productId);
  const changes = useProductChanges(productId);
  const { data: categories } = useCategories();

  const loading = movements.isLoading || sales.isLoading;

  const salesSummary = useMemo(() => {
    const live = (sales.data ?? []).filter((s) => s.status === "completed" || s.status === "refunded");
    return {
      count: new Set(live.map((s) => s.orderId)).size,
      units: live.reduce((t, s) => t + s.quantity, 0),
      value: live.reduce((t, s) => t + s.total, 0),
      last: live[0]?.at ?? null,
    };
  }, [sales.data]);

  const timeline = useMemo(() => {
    const items: TimelineItem[] = [];
    const moved = movements.data ?? [];
    const refs = new Set(moved.filter((m) => m.kind === "sale").map((m) => m.orderRef));
    for (const m of moved) items.push({ type: "movement", at: m.at, movement: m });
    // A sale that moved no stock (untracked product, imported history) still
    // belongs on the timeline; one that did is already there as a movement.
    for (const s of sales.data ?? []) {
      if (!refs.has(s.orderId.slice(0, 8).toLowerCase())) items.push({ type: "sale", at: s.at, sale: s });
    }
    for (const c of changes.data ?? []) items.push({ type: "change", at: c.at, change: c });
    return items.sort((a, b) => b.at.localeCompare(a.at));
  }, [movements.data, sales.data, changes.data]);

  const stockRows = useMemo(() => {
    const all = movements.data ?? [];
    if (stockFilter === "in") return all.filter((m) => m.quantity > 0);
    if (stockFilter === "out") return all.filter((m) => m.quantity < 0);
    if (stockFilter === "manual") return all.filter((m) => MANUAL.includes(m.kind));
    return all;
  }, [movements.data, stockFilter]);

  const catName = (id: unknown) => categories?.find((c) => c.id === id)?.name ?? "none";

  function pick(next: Tab) {
    setTab(next);
    setShown(PAGE);
  }

  const list: React.ReactNode[] =
    tab === "timeline"
      ? timeline.map((i) =>
          i.type === "movement" ? (
            <MovementRow key={`m-${i.movement.id}`} m={i.movement} />
          ) : i.type === "sale" ? (
            <SaleRow key={`s-${i.sale.id}`} s={i.sale} />
          ) : (
            <ChangeRow key={`c-${i.change.id}`} c={i.change} catName={catName} />
          )
        )
      : tab === "stock"
        ? stockRows.map((m) => <MovementRow key={m.id} m={m} showBalance />)
        : (sales.data ?? []).map((s) => <SaleRow key={s.id} s={s} />);

  return (
    <Card>
      <CardHeader className="space-y-3">
        <CardTitle className="text-base">Activity</CardTitle>
        <div className="flex gap-1 rounded-md bg-secondary/60 p-1">
          {(
            [
              ["timeline", "Timeline"],
              ["stock", "Stock"],
              ["sales", "Sales"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => pick(key)}
              aria-pressed={tab === key}
              className={cn(
                "flex-1 rounded px-3 py-1.5 text-sm font-medium transition-colors",
                tab === key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {tab === "stock" && (
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "All"],
                ["in", "In"],
                ["out", "Out"],
                ["manual", "Adjustments"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setStockFilter(key);
                  setShown(PAGE);
                }}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                  stockFilter === key ? "border-foreground text-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {tab === "sales" && salesSummary.count > 0 && (
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{formatQty(salesSummary.units)} sold</span> in{" "}
            {salesSummary.count} {salesSummary.count === 1 ? "sale" : "sales"} · {money(salesSummary.value)}
            {salesSummary.last && ` · last sold ${new Date(salesSummary.last).toLocaleDateString("en-GH", { day: "numeric", month: "short" })}`}
          </p>
        )}

        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : list.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {tab === "sales"
              ? "This product hasn't been sold yet."
              : tab === "stock"
                ? !tracked
                  ? "Stock isn't tracked for this product."
                  : stockFilter === "all"
                    ? "No stock movements yet."
                    : "Nothing of this kind yet."
                : "Nothing has happened to this product yet."}
          </p>
        ) : (
          <>
            <ul className="divide-y divide-border">{list.slice(0, shown)}</ul>
            {list.length > shown && (
              <button
                type="button"
                onClick={() => setShown((n) => n + 20)}
                className="w-full pt-1 text-center text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                Show more ({list.length - shown} left)
              </button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

type TimelineItem =
  | { type: "movement"; at: string; movement: ProductMovement }
  | { type: "sale"; at: string; sale: ProductSale }
  | { type: "change"; at: string; change: ProductChange };

function Row({
  title,
  meta,
  note,
  right,
  rightTone,
}: {
  title: React.ReactNode;
  meta: React.ReactNode;
  note?: React.ReactNode;
  right?: React.ReactNode;
  rightTone?: "in" | "out" | "bad";
}) {
  return (
    <li className="flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        {note && <p className="break-words text-xs text-muted-foreground">{note}</p>}
        <p className="text-xs text-muted-foreground">{meta}</p>
      </div>
      {right !== undefined && (
        <p
          className={cn(
            "shrink-0 text-sm font-semibold tabular-nums",
            rightTone === "in" && "text-success",
            rightTone === "bad" && "text-destructive"
          )}
        >
          {right}
        </p>
      )}
    </li>
  );
}

function MovementRow({ m, showBalance }: { m: ProductMovement; showBalance?: boolean }) {
  const tone = KIND_TONE[m.kind];
  const late = new Date(m.recordedAt).toDateString() !== new Date(m.at).toDateString();
  const note =
    m.kind === "unrecorded"
      ? "Stock changed with no record of why"
      : m.notes && !/^Sale - Order /.test(m.notes)
        ? m.notes
        : null;
  return (
    <Row
      title={KIND_LABEL[m.kind] ?? m.kind}
      note={note}
      meta={
        <>
          {showBalance && <span className="tabular-nums">{formatQty(m.before)} → {formatQty(m.after)} · </span>}
          {when(m.at)}
          {m.who ? ` · ${m.who}` : ""}
          {late && ` · entered ${new Date(m.recordedAt).toLocaleDateString("en-GH", { day: "numeric", month: "short" })}`}
          {m.orderId && (
            <>
              {" · "}
              <Link href={`/orders/${m.orderId}`} className="underline-offset-2 hover:underline">
                Sale {m.orderId.slice(0, 8).toUpperCase()}
              </Link>
            </>
          )}
        </>
      }
      right={signed(m.quantity)}
      rightTone={tone === "danger" ? "bad" : m.quantity > 0 ? "in" : "out"}
    />
  );
}

function SaleRow({ s }: { s: ProductSale }) {
  const status = s.status === "voided" ? "Cancelled" : s.status === "refunded" ? "Refunded" : null;
  return (
    <Row
      title={
        <>
          Sold {formatQty(s.quantity)}
          {s.unitName ? ` ${s.unitName}` : ""} × {money(s.unitPrice)}
          {status && <span className="ml-2 text-xs font-normal text-warning">{status}</span>}
        </>
      }
      note={s.discount > 0 ? `${money(s.discount)} discount` : null}
      meta={
        <>
          {when(s.at)}
          {s.cashier ? ` · ${s.cashier}` : ""}
          {" · "}
          <Link href={`/orders/${s.orderId}`} className="underline-offset-2 hover:underline">
            Sale {s.orderId.slice(0, 8).toUpperCase()}
          </Link>
        </>
      }
      right={money(s.total)}
    />
  );
}

const FIELD: Record<string, string> = {
  name: "Name",
  base_price: "Selling price",
  cost_price: "Cost price",
  category_id: "Category",
  unit: "Unit",
  is_active: "Status",
  track_inventory: "Stock tracking",
  tax_rate: "Tax rate",
};

function ChangeRow({ c, catName }: { c: ProductChange; catName: (id: unknown) => string }) {
  const show = (field: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return "none";
    if (field === "base_price" || field === "cost_price") return money(Number(v));
    if (field === "category_id") return catName(v);
    if (field === "is_active") return v ? "active" : "removed";
    if (field === "track_inventory") return v ? "on" : "off";
    if (field === "tax_rate") return `${(Number(v) * 100).toFixed(1)}%`;
    return String(v);
  };
  const title =
    c.action === "create"
      ? "Product created"
      : c.action === "delete"
        ? "Product deleted"
        : c.changes.length === 1 && c.changes[0].field === "is_active"
          ? c.changes[0].after ? "Product restored" : "Product removed"
          : "Details changed";
  return (
    <Row
      title={title}
      note={
        c.changes.length > 0 && title === "Details changed"
          ? c.changes.map((x) => `${FIELD[x.field] ?? x.field}: ${show(x.field, x.before)} → ${show(x.field, x.after)}`).join(" · ")
          : null
      }
      meta={`${when(c.at)}${c.who ? ` · ${c.who}` : ""}`}
    />
  );
}
