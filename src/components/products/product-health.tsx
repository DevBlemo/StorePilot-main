"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Info, Loader2, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useUpdateProduct, type ProductWithCategory } from "@/hooks/use-products";
import {
  ISSUES,
  ISSUE_ORDER,
  type IssueKey,
  type ProductIssue,
} from "@/lib/products/completeness";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils/cn";

/* ── Badges on a product row ─────────────────────────────────────────── */

export function IssueBadges({ issues, max = 2 }: { issues: ProductIssue[]; max?: number }) {
  if (!issues.length) return null;
  const critical = issues.filter((i) => i.severity === "critical");
  const shown = (critical.length ? critical : issues).slice(0, max);
  const rest = issues.length - shown.length;
  return (
    <span className="flex flex-wrap items-center gap-1" title={issues.map((i) => i.label).join(", ")}>
      {shown.map((i) => (
        <Badge
          key={i.key}
          variant={i.severity === "critical" ? "warning" : "secondary"}
          className="shrink-0 text-[10px] py-0"
        >
          {i.label}
        </Badge>
      ))}
      {rest > 0 && <span className="text-[10px] text-muted-foreground">+{rest} more</span>}
    </span>
  );
}

/* ── Summary panel above the list ────────────────────────────────────── */

export function ProductHealthPanel({
  total,
  counts,
  incomplete,
  critical,
  active,
  onSelect,
  onFix,
}: {
  total: number;
  counts: Record<IssueKey, number>;
  incomplete: number;
  critical: number;
  active: IssueKey | "any" | null;
  onSelect: (k: IssueKey | "any" | null) => void;
  onFix: () => void;
}) {
  if (total === 0) return null;
  if (incomplete === 0) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
        <CheckCircle2 className="h-4 w-4 text-success" />
        Every product has a price, cost and category.
      </div>
    );
  }
  const chips = ISSUE_ORDER.filter((k) => counts[k] > 0);
  return (
    <div
      className={cn(
        "space-y-3 rounded-lg border p-3",
        critical ? "border-warning/30 bg-warning-subtle" : "border-border bg-card"
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <p className="flex items-start gap-2 text-sm">
          {critical ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          )}
          <span>
            <span className="font-semibold">
              {incomplete} of {total} {total === 1 ? "product has" : "products have"} incomplete details.
            </span>{" "}
            {critical > 0 ? (
              <span className="text-muted-foreground">
                {critical} {critical === 1 ? "is" : "are"} missing something that affects money. Their profit and
                stock value are left out of totals until fixed, not counted as zero.
              </span>
            ) : (
              <span className="text-muted-foreground">Nothing affects your figures; finishing them improves reports.</span>
            )}
          </span>
        </p>
        <Button size="sm" className="shrink-0" onClick={onFix}>
          <Wrench className="mr-1.5 h-3.5 w-3.5" />
          Fix missing details
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Chip on={active === "any"} onClick={() => onSelect(active === "any" ? null : "any")}>
          All incomplete <Count n={incomplete} />
        </Chip>
        {chips.map((k) => (
          <Chip
            key={k}
            on={active === k}
            tone={ISSUES[k].severity}
            onClick={() => onSelect(active === k ? null : k)}
          >
            {ISSUES[k].label} <Count n={counts[k]} />
          </Chip>
        ))}
        {active && (
          <button type="button" onClick={() => onSelect(null)} className="px-2 text-xs text-muted-foreground underline">
            Show all products
          </button>
        )}
      </div>
    </div>
  );
}

function Chip({
  on,
  tone,
  onClick,
  children,
}: {
  on: boolean;
  tone?: "critical" | "recommended";
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
        on
          ? "border-primary bg-primary text-primary-foreground"
          : tone === "critical"
            ? "border-warning/40 bg-background text-foreground hover:bg-muted"
            : "border-border bg-background text-muted-foreground hover:bg-muted"
      )}
    >
      {tone === "critical" && !on && <span className="h-1.5 w-1.5 rounded-full bg-warning" />}
      {children}
    </button>
  );
}

const Count = ({ n }: { n: number }) => (
  <span className="rounded-full bg-foreground/5 px-1.5 text-[11px] tabular-nums">{n}</span>
);

/* ── Fix-up window ───────────────────────────────────────────────────── */

export type IncompleteItem = { product: ProductWithCategory; issues: ProductIssue[] };

/**
 * Fill in what's missing, product by product, without opening each one.
 * Only the missing fields are shown for each product. Stock problems are
 * fixed in Stock (with a counted adjustment), so those link there.
 */
export function FixRecordsDialog({
  open,
  onOpenChange,
  items,
  categories,
  onOpenProduct,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  items: IncompleteItem[];
  categories: { id: string; name: string }[];
  onOpenProduct: (p: ProductWithCategory) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Fix missing details</DialogTitle>
          <DialogDescription>
            {items.length
              ? `${items.length} ${items.length === 1 ? "product needs" : "products need"} attention. Fill in what you know and save each one.`
              : "Nothing left to fix here."}
          </DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-sm text-muted-foreground">
            <CheckCircle2 className="h-8 w-8 text-success" />
            All done.
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-lg border">
            {items.slice(0, 100).map((it) => (
              <FixRow
                key={it.product.id}
                item={it}
                categories={categories}
                onOpenProduct={() => onOpenProduct(it.product)}
              />
            ))}
          </ul>
        )}
        {items.length > 100 && (
          <p className="text-xs text-muted-foreground">
            Showing the first 100. Save these and the next ones appear.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FixRow({
  item,
  categories,
  onOpenProduct,
}: {
  item: IncompleteItem;
  categories: { id: string; name: string }[];
  onOpenProduct: () => void;
}) {
  const { product: p, issues } = item;
  const keys = new Set(issues.map((i) => i.key));
  const update = useUpdateProduct();
  const needsPrice = keys.has("no_price") || keys.has("cost_above_price");
  const needsCost = keys.has("no_cost") || keys.has("cost_above_price");
  const [price, setPrice] = useState(Number(p.base_price) > 0 ? String(p.base_price) : "");
  const [cost, setCost] = useState(Number(p.cost_price) > 0 ? String(p.cost_price) : "");
  const [category, setCategory] = useState(p.category_id ?? "");
  const editable = needsPrice || needsCost || keys.has("no_category");
  const stockOnly = issues.filter((i) => i.field === "stock");

  const priceN = parseFloat(price);
  const costN = parseFloat(cost);
  const belowCost = priceN > 0 && costN > 0 && costN > priceN;

  async function save() {
    const updates: Record<string, unknown> = {};
    if (needsPrice) {
      if (!(priceN > 0)) return toast.error(`Enter a selling price for ${p.name}`);
      updates.base_price = priceN;
    }
    if (needsCost) {
      if (!(costN > 0)) return toast.error(`Enter a cost price for ${p.name}`);
      updates.cost_price = costN;
    }
    if (keys.has("no_category") && category) updates.category_id = category;
    if (!Object.keys(updates).length) return toast.info("Nothing filled in yet");
    try {
      await update.mutateAsync({ id: p.id, ...updates });
      toast.success("Saved", { description: p.name });
    } catch (err) {
      toast.error("Couldn't save", { description: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={onOpenProduct} className="text-left text-sm font-semibold hover:underline">
          {p.name}
        </button>
        <IssueBadges issues={issues} max={4} />
      </div>
      {editable && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {needsCost && (
            <Input
              aria-label="Cost price"
              type="number"
              min="0"
              step="0.01"
              placeholder="Cost price"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
          )}
          {needsPrice && (
            <Input
              aria-label="Selling price"
              type="number"
              min="0"
              step="0.01"
              placeholder="Selling price"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          )}
          {keys.has("no_category") && (
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger aria-label="Category">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}
      {belowCost && <p className="text-xs text-warning">The cost is higher than the selling price, so each sale would lose money.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {stockOnly.length > 0 && (
            <>
              {stockOnly.map((i) => i.label).join(" and ")}: fix it in{" "}
              <Link href="/inventory" className="underline">
                Stock
              </Link>
              .
            </>
          )}
        </p>
        {editable && (
          <Button size="sm" onClick={save} disabled={update.isPending}>
            {update.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            Save
          </Button>
        )}
      </div>
    </li>
  );
}
