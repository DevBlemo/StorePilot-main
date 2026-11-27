"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * URL-driven search and paging for the admin server-rendered tables.
 *
 * The tables are server components, so the URL is the state: changing `?q=`
 * or `?page=` is what re-runs the query in Postgres. Both controls write
 * through the same helper so they compose — searching returns you to page 1,
 * because staying on page 7 of a result set that now has two pages shows an
 * empty table for no visible reason.
 */

function useParamWriter() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const write = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    const qs = next.toString();
    startTransition(() => {
      // scroll:false keeps a long table from jumping to the top on every
      // keystroke while the results underneath change.
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  };

  return { write, pending, params };
}

export function AdminTableSearch({
  placeholder = "Search…",
  /** Fields this table actually searches, shown as a hint. */
  hint,
}: {
  placeholder?: string;
  hint?: string;
}) {
  const { write, pending, params } = useParamWriter();
  const urlQuery = params.get("q") ?? "";
  const [value, setValue] = useState(urlQuery);
  const [seenUrlQuery, setSeenUrlQuery] = useState(urlQuery);

  // Keep in step when the URL changes from elsewhere — the back button, a
  // filter cleared by another control — without fighting what is being typed.
  // Adjusted during render rather than from an effect: React re-runs this
  // component immediately without committing the intermediate paint, so
  // there is no flash of the stale value and no second render pass.
  if (urlQuery !== seenUrlQuery) {
    setSeenUrlQuery(urlQuery);
    setValue(urlQuery);
  }

  // Debounced: every keystroke would otherwise be a database round trip.
  useEffect(() => {
    if (value === urlQuery) return;
    const id = window.setTimeout(() => write({ q: value, page: null }), 300);
    return () => window.clearTimeout(id);
    // `write` is recreated per render; depending on it would reset the timer
    // on every render and the query would never fire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, urlQuery]);

  return (
    <div className="space-y-1">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          role="searchbox"
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          className="pl-9 pr-9"
        />
        <span className="absolute right-2 top-1/2 -translate-y-1/2">
          {pending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
          ) : value ? (
            <button
              type="button"
              onClick={() => setValue("")}
              aria-label="Clear search"
              className="rounded-sm p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </span>
      </div>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function AdminPagination({
  page,
  pageCount,
  total,
  pageSize,
  label = "rows",
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  label?: string;
}) {
  const { write, pending } = useParamWriter();
  if (pageCount <= 1) return null;

  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  const go = (n: number) => write({ page: n <= 1 ? null : String(n) });

  return (
    <div className="flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-muted-foreground">
        Showing <span className="font-medium text-foreground">{first}</span>–
        <span className="font-medium text-foreground">{last}</span> of{" "}
        <span className="font-medium text-foreground">{total.toLocaleString()}</span>{" "}
        {label}
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => go(page - 1)}
          disabled={page <= 1 || pending}
        >
          <ChevronLeft className="h-4 w-4" />
          <span className="sr-only sm:not-sr-only sm:ml-1">Previous</span>
        </Button>
        <span className="text-xs tabular-nums text-muted-foreground">
          Page {page} of {pageCount}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => go(page + 1)}
          disabled={page >= pageCount || pending}
        >
          <span className="sr-only sm:not-sr-only sm:mr-1">Next</span>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
