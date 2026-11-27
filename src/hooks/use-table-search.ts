"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { queryTerms, rowMatches } from "@/lib/utils/search";

/**
 * Free-text search over a table's rows.
 *
 * Pairs with `usePagination`: filter first, then page the result, so page
 * counts describe what the user is actually looking at. `usePagination`
 * clamps on read, so a search that shrinks the list past the current page
 * lands them on the last page rather than an empty one.
 *
 * `useDeferredValue` is what keeps typing smooth on a large table: the input
 * updates on every keystroke while the filtering runs against a value React
 * is allowed to lag, so a slow pass never blocks the next character. Filtering
 * itself is a substring test against a haystack cached per row object, so the
 * cost after the first pass is close to nothing.
 */
export function useTableSearch<T>(rows: readonly T[]) {
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);

  const results = useMemo(() => {
    const terms = queryTerms(deferred);
    if (terms.length === 0) return rows;
    return rows.filter((row) => rowMatches(row, terms));
  }, [rows, deferred]);

  return {
    query,
    setQuery,
    results,
    /** True once a query is typed — drives "no results" vs "nothing here yet". */
    isSearching: queryTerms(deferred).length > 0,
    /** True while the filtered view is still catching up with the input. */
    isStale: query !== deferred,
  };
}
