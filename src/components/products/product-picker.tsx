"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { useCategories } from "@/hooks/use-categories";
import { searchProducts } from "@/lib/products/search";
import { cn } from "@/lib/utils/cn";
import type { ProductWithCategory } from "@/hooks/use-products";

/**
 * Pick a product by typing or by category.
 *
 * A plain <select> is fine for a shop with a dozen lines and useless for one
 * with three hundred — the whole catalogue arrives as one flat scroll and the
 * only way in is the mouse wheel. This is the same control with a search box
 * and the category tabs from the till, so a user reaches a product the way
 * they already think about it: by name or by aisle.
 *
 * Filtering is client-side on purpose. The caller already holds the full
 * branch catalogue (it needs it to price the line), so narrowing here costs
 * nothing and keeps every product resolvable by id after it's chosen.
 */

const ALL = "__all__";

export function ProductPicker({
  id,
  products,
  value,
  onChange,
  placeholder = "Pick a product…",
  disabled,
  className,
}: {
  id?: string;
  products: ProductWithCategory[];
  value: string;
  onChange: (productId: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>(ALL);
  const [active, setActive] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = `${useId()}-listbox`;

  const { data: categories } = useCategories();

  const selected = useMemo(
    () => products.find((p) => p.id === value) ?? null,
    [products, value]
  );

  // Only offer categories something in this catalogue actually sits in — an
  // empty tab is a dead end.
  const tabs = useMemo(() => {
    const used = new Set(
      products.map((p) => p.category_id).filter((c): c is string => !!c)
    );
    return (categories ?? []).filter((c) => used.has(c.id));
  }, [categories, products]);

  const results = useMemo(() => {
    const inCategory = products.filter(
      (p) => category === ALL || p.category_id === category
    );
    // The app-wide product ranking: names starting with the query first,
    // then word starts, then anywhere — every word
    // has to land somewhere, so "cola 500" narrows the way a user expects.
    return searchProducts(inCategory, query) as ProductWithCategory[];
  }, [products, query, category]);

  // A highlight left pointing past the end of a list that shrank under it
  // would send Enter to nothing. Every narrowing action resets it to 0; this
  // clamp covers the catalogue itself changing while the panel is open.
  const activeIdx = Math.min(active, Math.max(results.length - 1, 0));

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(`[data-idx="${activeIdx}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, open]);

  const choose = (productId: string) => {
    onChange(productId);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(Math.min(activeIdx + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(activeIdx - 1, 0));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(Math.max(results.length - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[activeIdx];
      if (hit) choose(hit.id);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Each visit starts from a clean search; the category stays put so
        // entering six drinks in a row doesn't mean re-picking the aisle.
        if (next) {
          setQuery("");
          setActive(0);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
            className
          )}
        >
          <span
            className={cn(
              "line-clamp-1 text-left",
              !selected && "text-muted-foreground"
            )}
          >
            {selected ? selected.name : placeholder}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0"
        // Radix parks focus on the panel; the search box is the only thing
        // anyone wants to type into.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <div className="border-b border-border p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              placeholder="Search products…"
              className="h-9 pl-9 pr-9"
              aria-label="Search products"
              aria-controls={listboxId}
              aria-activedescendant={
                results[activeIdx]
                  ? `${listboxId}-${results[activeIdx].id}`
                  : undefined
              }
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setActive(0);
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {tabs.length > 0 && (
            <div className="mt-2 flex gap-1 overflow-x-auto pb-0.5">
              <CategoryChip
                label="All"
                selected={category === ALL}
                onSelect={() => {
                  setCategory(ALL);
                  setActive(0);
                }}
              />
              {tabs.map((c) => (
                <CategoryChip
                  key={c.id}
                  label={c.name}
                  selected={category === c.id}
                  onSelect={() => {
                    setCategory(c.id);
                    setActive(0);
                  }}
                />
              ))}
            </div>
          )}
        </div>

        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          className="max-h-64 overflow-y-auto p-1"
        >
          {results.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              {products.length === 0
                ? "No products in this branch yet."
                : "Nothing matches that."}
            </p>
          ) : (
            results.map((p, i) => {
              const isSelected = p.id === value;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  id={`${listboxId}-${p.id}`}
                  data-idx={i}
                  aria-selected={isSelected}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(p.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left text-sm",
                    i === activeIdx && "bg-accent text-accent-foreground"
                  )}
                >
                  <Check
                    className={cn(
                      "h-4 w-4 shrink-0",
                      isSelected ? "opacity-100" : "opacity-0"
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-1">{p.name}</span>
                    {p.categories?.name && (
                      <span className="line-clamp-1 text-xs text-muted-foreground">
                        {p.categories.name}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    GH₵ {Number(p.base_price).toFixed(2)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CategoryChip({
  label,
  selected,
  onSelect,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "shrink-0 rounded-full border px-2.5 py-1 text-xs whitespace-nowrap transition-colors",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground"
      )}
    >
      {label}
    </button>
  );
}
