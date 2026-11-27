"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, PackageCheck, PackageX, Search, X } from "lucide-react";
import { useInventory } from "@/hooks/use-inventory";
import { useAuthStore } from "@/stores/auth-store";
import { usePosSessionStore } from "@/stores/pos-session-store";
import { restockList, type RestockRow } from "@/lib/inventory/restock";
import { cn } from "@/lib/utils/cn";

/**
 * What needs restocking at this branch, for the person at the till: out of
 * stock first, then running low. A full screen like Transactions, so the
 * back gesture returns to the till.
 *
 * Read-only on purpose. Cashiers see what to tell the manager; changing
 * stock stays in the back office, where it is permissioned and logged.
 */

type Filter = "out_of_stock" | "low_stock" | "all";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "out_of_stock", label: "Out of stock" },
  { value: "low_stock", label: "Running low" },
  { value: "all", label: "All" },
];

const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function RestockScreen() {
  const router = useRouter();
  const activeCashier = usePosSessionStore((s) => s.activeCashier);
  const branch = useAuthStore((s) => s.currentBranch);
  const { data: inventory, isLoading, error } = useInventory();

  // Same rule as Transactions: nobody punched in after a reload means back
  // to the till's PIN pad.
  useEffect(() => {
    if (!activeCashier) router.replace("/terminal");
  }, [activeCashier, router]);

  // null until the cashier picks: then the screen opens on whichever list
  // has something in it.
  const [filter, setFilter] = useState<Filter | null>(null);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);

  const rows = useMemo(() => restockList(inventory), [inventory]);
  const counts = useMemo(
    () => ({
      out_of_stock: rows.filter((r) => r.status === "out_of_stock").length,
      low_stock: rows.filter((r) => r.status === "low_stock").length,
      all: rows.length,
    }),
    [rows]
  );

  const effective: Filter =
    filter ?? (counts.out_of_stock === 0 && counts.low_stock > 0 ? "low_stock" : "out_of_stock");

  const visible = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (effective === "all" || r.status === effective) &&
        (!q || r.name.toLowerCase().includes(q))
    );
  }, [rows, effective, deferredSearch]);

  if (!activeCashier) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="shrink-0 border-b border-border bg-background">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-2 pt-2 sm:px-4 sm:pt-3">
          <Link
            href="/terminal"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-muted"
            aria-label="Back to the till"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold tracking-tight">Restock list</h1>
            <p className="truncate text-xs text-muted-foreground">
              {branch?.name ?? "This branch"} · Let your manager know what needs restocking
            </p>
          </div>
        </div>

        <div className="mx-auto w-full max-w-3xl space-y-3 px-4 pb-3 pt-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products"
              className="sp-pill-field h-12 w-full rounded-full border border-border bg-muted pl-11 pr-11 text-base outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:bg-background sm:text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-thin">
            {FILTERS.map((f) => {
              const on = effective === f.value;
              return (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  )}
                >
                  {f.label}
                  <span className={cn("tabular-nums text-xs", on ? "opacity-80" : "opacity-70")}>
                    {counts[f.value]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-3">
          {isLoading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              Couldn&apos;t load stock. Check your connection and try again.
            </p>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center">
              <PackageCheck className="mb-3 h-10 w-10 text-success" />
              <p className="font-semibold">Everything is in stock</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Nothing at this branch is out or running low.
              </p>
            </div>
          ) : visible.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              No products match your search.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {visible.map((r) => (
                <RestockItem key={r.productId} row={r} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function RestockItem({ row: r }: { row: RestockRow }) {
  const out = r.status === "out_of_stock";
  return (
    <li className="flex items-center gap-3 py-3">
      <div
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
          out ? "bg-danger-subtle text-destructive" : "bg-warning-subtle text-warning"
        )}
      >
        <PackageX className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium leading-snug">{r.name}</p>
        <p className="text-xs text-muted-foreground">
          {r.reorderPoint > 0 ? `Reorder at ${qty(r.reorderPoint)}` : "No reorder level set"}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn("text-sm font-semibold tabular-nums", out ? "text-destructive" : "text-warning")}>
          {out ? "None left" : `${qty(r.onHand)} left`}
        </p>
        {r.onHand < 0 && (
          <p className="text-[11px] text-muted-foreground">Recorded {qty(r.onHand)}</p>
        )}
      </div>
    </li>
  );
}
