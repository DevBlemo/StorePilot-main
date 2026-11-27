/**
 * Free-text matching over arbitrary table rows.
 *
 * The requirement is that a user can type anything they can see — a name, a
 * phone number, a reference, a status, an amount, a date — without choosing a
 * column first. So rather than search named fields, each row is flattened
 * into one searchable string and the query is matched against that.
 *
 * Two decisions do most of the work:
 *
 *   - Every term must match, but each may match a different field. Typing
 *     "kwame momo" finds Kwame's mobile-money sale even though no single
 *     field contains both words. This is what makes a vague query narrow
 *     rather than widen the result set.
 *   - Dates and numbers are indexed in several forms, because the string a
 *     row stores is rarely the string a person types. Nobody searches for
 *     "2025-12-30T00:00:00Z".
 */

/** Fields never worth searching: opaque ids the user cannot see or type. */
const SKIP_KEYS = /^(id|.*_id|org_id|created_by|updated_by|metadata)$/i;

/** Keys whose value should still be searchable despite matching SKIP_KEYS. */
const KEEP_KEYS = /^(invoice_number|receipt|reference|provider_ref)$/i;

/**
 * Lowercase, strip accents, collapse whitespace.
 *
 * Diacritics are folded so "Ámà" is found by typing "ama" — names in this
 * market carry them and nobody reaches for the accented keys mid-search.
 */
export function normalise(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Render a date in the several shapes a person might type it. */
function dateForms(d: Date): string {
  if (Number.isNaN(d.getTime())) return "";
  const iso = d.toISOString();
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const month = d.toLocaleString("en", { month: "long", timeZone: "UTC" });
  const short = d.toLocaleString("en", { month: "short", timeZone: "UTC" });
  // ISO, day-first, month name — the three ways this gets written down.
  return `${iso.slice(0, 10)} ${dd}/${mm}/${yyyy} ${dd}-${mm}-${yyyy} ${month} ${short} ${yyyy}`;
}

/** Render a number so both "247" and "247.00" find the same row. */
function numberForms(n: number): string {
  if (!Number.isFinite(n)) return "";
  const fixed = n.toFixed(2);
  const plain = String(n);
  const grouped = n.toLocaleString("en-US");
  return `${plain} ${fixed} ${grouped}`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]|$)/;

/**
 * Flatten a row into one searchable string.
 *
 * Walks nested objects, which matters because rows here routinely carry
 * joined relations — `products: { name }`, `branches: { name }` — and the
 * name a user searches for lives in the join, not the row.
 */
function flatten(value: unknown, depth = 0, out: string[] = []): string[] {
  if (value === null || value === undefined || depth > 3) return out;

  if (typeof value === "string") {
    out.push(value);
    // A date arriving as a string is still a date to whoever is searching.
    if (ISO_DATE.test(value)) {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) out.push(dateForms(d));
    }
    return out;
  }
  if (typeof value === "number") {
    out.push(numberForms(value));
    return out;
  }
  if (typeof value === "boolean") {
    out.push(value ? "yes true" : "no false");
    return out;
  }
  if (value instanceof Date) {
    out.push(dateForms(value));
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) flatten(item, depth + 1, out);
    return out;
  }
  if (typeof value === "object") {
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (SKIP_KEYS.test(key) && !KEEP_KEYS.test(key)) continue;
      flatten(v, depth + 1, out);
    }
  }
  return out;
}

/**
 * Haystacks are cached against the row object itself.
 *
 * Rows come from react-query and keep their identity between renders, so a
 * table of several thousand is flattened once and every subsequent keystroke
 * is a substring test. A WeakMap means the cache cannot keep dead rows alive
 * after a refetch replaces them.
 */
const haystacks = new WeakMap<object, string>();

export function haystackFor(row: unknown): string {
  if (row === null || typeof row !== "object") return normalise(String(row ?? ""));
  const cached = haystacks.get(row as object);
  if (cached !== undefined) return cached;
  const built = normalise(flatten(row).join(" "));
  haystacks.set(row as object, built);
  return built;
}

/** Split a query into terms, honouring "quoted phrases". */
export function queryTerms(query: string): string[] {
  const terms: string[] = [];
  const pattern = /"([^"]+)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(query)) !== null) {
    const term = normalise(m[1] ?? m[2] ?? "");
    if (term) terms.push(term);
  }
  return terms;
}

/** True when every term appears somewhere in the row. */
export function rowMatches(row: unknown, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const hay = haystackFor(row);
  for (const term of terms) {
    if (!hay.includes(term)) return false;
  }
  return true;
}

/** Filter rows by a raw query string. Returns the input when the query is empty. */
export function searchRows<T>(rows: readonly T[], query: string): readonly T[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return rows;
  return rows.filter((r) => rowMatches(r, terms));
}
