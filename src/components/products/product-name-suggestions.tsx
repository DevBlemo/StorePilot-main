"use client";

import { Fragment, useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ExternalLink, PackagePlus, RotateCcw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useProducts, type ProductWithCategory } from "@/hooks/use-products";
import { useInventory } from "@/hooks/use-inventory";
import {
  buildNameSuggester,
  type NameSuggestion,
} from "@/lib/products/identity";
import { cn } from "@/lib/utils/cn";

const MATCH_LABEL: Record<NameSuggestion<ProductWithCategory>["match"], string> = {
  same: "Same name",
  removed: "Removed earlier",
  similar: "Very similar",
  contains: "Similar name",
};

const MATCH_VARIANT = {
  same: "destructive",
  removed: "secondary",
  similar: "warning",
  contains: "outline",
} as const;

/**
 * Products already in the branch whose names match what is being typed.
 *
 * Shown under the name field while adding a product, so an existing product
 * is found before a second one is made. Picking one never fills the name in
 * (that would just type the duplicate); it opens the product for a look,
 * with the usual next steps: add stock to it, open it, or restore it.
 *
 * Works from the catalogue already loaded for the Products page, so typing
 * costs no requests.
 */
export function ProductNameSuggestions({
  query,
  pending,
  onAddStock,
  onRestore,
}: {
  query: string;
  pending: boolean;
  onAddStock: (product: ProductWithCategory) => void;
  onRestore: (product: ProductWithCategory) => void;
}) {
  const deferred = useDeferredValue(query);
  const { data: active } = useProducts();
  const { data: removed } = useProducts({ is_active: false });
  const { data: inventory } = useInventory();
  const [openId, setOpenId] = useState<string | null>(null);

  const suggest = useMemo(
    () => buildNameSuggester<ProductWithCategory>([...(active ?? []), ...(removed ?? [])]),
    [active, removed]
  );
  const suggestions = useMemo(() => suggest(deferred), [suggest, deferred]);

  const stock = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of inventory ?? []) {
      if (row.variant_id == null) map.set(row.product_id, Number(row.quantity));
    }
    return map;
  }, [inventory]);

  if (suggestions.length === 0) return null;

  const taken = suggestions.some((s) => s.match === "same");
  const words = deferred.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  return (
    <div
      className={cn(
        "rounded-lg border p-2",
        taken ? "border-destructive/40 bg-danger-subtle" : "border-warning/30 bg-warning-subtle"
      )}
    >
      <p
        className="flex items-center gap-1.5 px-1 pb-1.5 text-xs font-medium"
        aria-live="polite"
      >
        <Search className="h-3.5 w-3.5 shrink-0" />
        {taken
          ? "This product is already in your list. Use it instead of adding it again."
          : suggestions[0].match === "removed"
            ? "A product with this name was removed earlier. Restore it to keep its history together."
            : suggestions.length === 1
            ? "You already have a product with a similar name. Check it isn't the same one."
            : `You already have ${suggestions.length} products with similar names. Check none of them is the same one.`}
      </p>

      <ul className="space-y-1">
        {suggestions.map(({ product: p, match }) => {
          const open = openId === p.id;
          const qty = p.track_inventory ? stock.get(p.id) ?? 0 : null;
          return (
            <li key={p.id} className="rounded-md border bg-card">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : p.id)}
                className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm">
                    <Highlight text={p.name} words={words} />
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    GH₵ {Number(p.base_price).toFixed(2)}
                    {qty !== null && ` · ${qty.toLocaleString()} in stock`}
                  </span>
                </span>
                <Badge variant={MATCH_VARIANT[match]} className="shrink-0">
                  {MATCH_LABEL[match]}
                </Badge>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    open && "rotate-180"
                  )}
                />
              </button>

              {open && (
                <div className="space-y-2.5 border-t px-2.5 py-2.5">
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-4">
                    <Detail label="Category" value={p.categories?.name ?? "None"} />
                    <Detail label="Cost price" value={`GH₵ ${Number(p.cost_price ?? 0).toFixed(2)}`} />
                    <Detail label="Selling price" value={`GH₵ ${Number(p.base_price).toFixed(2)}`} />
                    <Detail
                      label="Stock"
                      value={qty === null ? "Not tracked" : `${qty.toLocaleString()} ${p.unit ?? ""}`.trim()}
                    />
                  </dl>
                  {p.description && (
                    <p className="text-xs text-muted-foreground">{p.description}</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {p.is_active ? (
                      p.track_inventory && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={pending}
                          onClick={() => onAddStock(p)}
                        >
                          <PackagePlus className="mr-1.5 h-3.5 w-3.5" /> Add stock to this
                        </Button>
                      )
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        disabled={pending}
                        onClick={() => onRestore(p)}
                      >
                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Restore it
                      </Button>
                    )}
                    {p.is_active && (
                      <Button asChild type="button" size="sm" variant="outline">
                        {/* New tab, so what's typed in this form isn't lost. */}
                        <Link href={`/products/${p.id}`} target="_blank" rel="noopener">
                          <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Open product
                        </Link>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setOpenId(null)}
                    >
                      Not this one
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate font-medium">{value}</dd>
    </div>
  );
}

/** The name with every typed word in bold, so it's clear why it matched. */
function Highlight({ text, words }: { text: string; words: string[] }) {
  if (words.length === 0) return <>{text}</>;
  const lower = text.toLowerCase();
  const marks = new Array<boolean>(text.length).fill(false);
  for (const w of words) {
    for (let i = lower.indexOf(w); i !== -1; i = lower.indexOf(w, i + 1)) {
      for (let j = i; j < i + w.length; j++) marks[j] = true;
    }
  }
  const parts: { text: string; bold: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.bold === marks[i]) last.text += text[i];
    else parts.push({ text: text[i], bold: marks[i] });
  }
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part.bold ? <strong className="font-semibold">{part.text}</strong> : part.text}
        </Fragment>
      ))}
    </>
  );
}
