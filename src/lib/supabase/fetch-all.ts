/**
 * Fetch every row of a query, a page at a time.
 *
 * The Supabase API returns at most 1,000 rows per request (the project's
 * "max rows" setting), silently. A list fetched in one request and searched
 * in the browser would therefore stop finding anything past row 1,000 —
 * the search looks fine and is quietly wrong. Paging with .range() closes
 * that gap; for the common case (under one page) it is still one request.
 *
 * `build` must return a fresh query with a stable ORDER BY, so pages neither
 * overlap nor skip rows.
 */
const PAGE = 1000;

type RangedQuery = {
  range: (
    from: number,
    to: number
  ) => PromiseLike<{ data: unknown; error: unknown }>;
};

export async function fetchAll<T>(
  build: () => RangedQuery,
  maxRows = 20_000
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < maxRows; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}
