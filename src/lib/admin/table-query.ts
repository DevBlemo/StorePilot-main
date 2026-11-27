import "server-only";

/**
 * Server-side search and paging for admin tables.
 *
 * The admin viewers read tables with thousands of rows, so both have to
 * happen in Postgres. Filtering a fetched page in the browser would answer
 * "no results" for a customer sitting on row 200 of 3,000 — confidently
 * wrong, which is worse than offering no search at all.
 *
 * State lives in the URL (`?q=` / `?page=`) rather than component state:
 * these are server components, so the URL is what re-runs the query, and it
 * makes a filtered view something an admin can bookmark or paste into a
 * ticket.
 */

export const ADMIN_PAGE_SIZE = 25;

export type TableParams = {
  /** Raw search text, trimmed. Empty string when absent. */
  q: string;
  /** 1-based. */
  page: number;
  /** Inclusive row offsets for `.range()`. */
  from: number;
  to: number;
  pageSize: number;
};

export function parseTableParams(
  searchParams: { q?: string; page?: string } | undefined,
  pageSize = ADMIN_PAGE_SIZE
): TableParams {
  const q = (searchParams?.q ?? "").trim();
  const raw = Number.parseInt(searchParams?.page ?? "1", 10);
  const page = Number.isFinite(raw) && raw > 0 ? raw : 1;
  const from = (page - 1) * pageSize;
  return { q, page, from, to: from + pageSize - 1, pageSize };
}

/** PostgREST treats these as delimiters inside an `or=(…)` list. */
function escapeForOr(value: string): string {
  return value.replace(/[(),]/g, " ").replace(/\s+/g, " ").trim();
}

export type SearchableColumns = {
  /** Text columns matched with a case-insensitive substring. */
  text?: string[];
  /**
   * Numeric columns matched only when the query parses as a number. `ilike`
   * against a numeric column is a Postgres type error, not a miss, so these
   * cannot simply be lumped in with the text ones.
   */
  numeric?: string[];
  /**
   * uuid columns matched only when the query looks like a full uuid. A
   * partial uuid is not a valid comparison value and would error.
   */
  uuid?: string[];
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Build the PostgREST `or=(…)` filter for a free-text query.
 *
 * Returns the clause rather than a wrapped query builder: supabase-js types
 * its builder through a dozen generics that encode the selected columns, and
 * a helper generic enough to accept any of them ends up accepting none. A
 * string composes with every table without fighting that.
 *
 * Callers apply it as `if (clause) query = query.or(clause)`.
 */
export function buildSearchClause(
  q: string,
  columns: SearchableColumns
): string | null {
  const term = escapeForOr(q);
  if (!term) return null;

  const clauses: string[] = [];

  for (const col of columns.text ?? []) {
    clauses.push(`${col}.ilike.*${term}*`);
  }

  // Only when the query is actually a number: `ilike` against a numeric
  // column is a Postgres type error, not a miss, so it would fail the whole
  // request rather than simply not match.
  const asNumber = Number(term.replace(/,/g, ""));
  if (term !== "" && Number.isFinite(asNumber)) {
    for (const col of columns.numeric ?? []) {
      clauses.push(`${col}.eq.${asNumber}`);
    }
  }

  // Likewise a partial uuid is not a valid comparison value.
  if (UUID_RE.test(term)) {
    for (const col of columns.uuid ?? []) {
      clauses.push(`${col}.eq.${term}`);
    }
  }

  return clauses.length ? clauses.join(",") : null;
}

/** Total pages for a row count, never below 1. */
export function pageCountFor(total: number, pageSize = ADMIN_PAGE_SIZE): number {
  return Math.max(1, Math.ceil((total ?? 0) / pageSize));
}
