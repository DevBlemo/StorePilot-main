"use client";

import { useCallback, useMemo, useState } from "react";

/**
 * Client-side paging for a table that already holds all its rows.
 *
 * Most tables in this app render a list the page has already fetched, so
 * paging is a slice rather than a round trip. Server-paged tables should keep
 * driving their own query and use `<Pagination>` on its own.
 *
 * The clamping is the part worth having in one place: when a filter shrinks
 * the list under the current page, staying on page 5 of a now-2-page list
 * shows an empty table with no obvious cause.
 *
 * It is done on read rather than by correcting state from an effect. Writing
 * state in response to state is an extra render and a lint error, and it is
 * unnecessary here — nothing needs the stored page to be in range, only the
 * page that gets used.
 */
export function usePagination<T>(rows: readonly T[], pageSize = 25) {
  const [stored, setStored] = useState(1);

  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, stored), pageCount);

  const setPage = useCallback(
    (next: number) => setStored(Math.max(1, next)),
    []
  );

  const pageRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  }, [rows, page, pageSize]);

  return { page, pageCount, pageSize, total, pageRows, setPage };
}
