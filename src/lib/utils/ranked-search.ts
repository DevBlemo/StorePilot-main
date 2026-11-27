/**
 * Ranked type-ahead search over a list already in memory.
 * ─────────────────────────────────────────────────────────────────────────────
 * Every search box in the app asks the same question — "which of these rows
 * did the person mean?" — and they used to answer it differently: some sent
 * each keystroke to the database, some matched one exact substring, none put
 * the best match first. This is the one answer.
 *
 * MATCHING
 *   - Case- and accent-insensitive; matches from the first character typed,
 *     anywhere in a field ("bedsh" finds "Kingsize Bedsheet").
 *   - Every word typed must match, but each may match a different field, so
 *     adding a word narrows the results instead of emptying them.
 *   - Phone fields match on digits alone, in local or international form:
 *     "024 330", "+233 24 330" and "024330" all find 0243303387.
 *
 * RANKING (per word, best field wins, weighted by the field's importance)
 *   exact field match  >  field starts with it  >  a word in it starts with
 *   it  >  contained anywhere.  Exact-code fields (order #, reference)
 *   jump straight to the top on an exact hit, so a typed receipt number is
 *   never outranked by a row that merely contains the digits.
 *   Ties keep the list's own order (newest first, alphabetical, …).
 *
 * COST
 *   Each row's fields are normalised once and cached against the row object
 *   (rows from react-query keep their identity between renders), so every
 *   keystroke after the first is string tests only.
 */

import { normalise, queryTerms } from "@/lib/utils/search";

export type SearchField = {
  value: string | number | null | undefined;
  /** Relative importance. Name-like fields ~3, secondary detail ~1. */
  weight?: number;
  /** A code (order #, reference): an exact hit outranks everything. */
  code?: boolean;
  /** Match on digits, folding a Ghana +233 prefix to the local leading 0. */
  phone?: boolean;
};

type Prepared = { text: string; weight: number; code: boolean; phone: boolean }[];

const EXACT_CODE = 10_000;
const EXACT = 100;
const PREFIX = 60;
const WORD_START = 40;
const CONTAINS = 10;

function digitsOnly(s: string): string {
  return s.replace(/\D+/g, "");
}

/** 233XXXXXXXXX → 0XXXXXXXXX, so international and local forms agree. */
function localPhone(digits: string): string {
  return digits.startsWith("233") && digits.length >= 12
    ? `0${digits.slice(3)}`
    : digits;
}

function scoreTerm(term: string, fields: Prepared): number {
  const termDigits = localPhone(digitsOnly(term));
  let best = 0;
  for (const f of fields) {
    if (!f.text) continue;
    let s = 0;
    if (f.phone) {
      // Phone numbers: only digit queries, and at least 3 of them, so a
      // single "0" doesn't match every customer.
      if (termDigits.length >= 3 && f.text.includes(termDigits)) {
        s = f.text.startsWith(termDigits) ? PREFIX : CONTAINS;
      }
    } else if (f.text === term) {
      s = f.code ? EXACT_CODE : EXACT;
    } else if (f.text.startsWith(term)) {
      s = PREFIX;
    } else {
      const at = f.text.indexOf(term);
      if (at > 0) {
        const before = f.text[at - 1];
        s = /[\s\-_/.,()#]/.test(before) ? WORD_START : CONTAINS;
      }
    }
    if (s > 0) best = Math.max(best, s * (s === EXACT_CODE ? 1 : f.weight));
  }
  return best;
}

/**
 * Build a searcher for one kind of row. Keep it at module scope (or memoise
 * it) so its cache survives between keystrokes.
 */
export function createSearcher<T extends object>(fields: (row: T) => SearchField[]) {
  const cache = new WeakMap<T, Prepared>();

  const prepare = (row: T): Prepared => {
    const hit = cache.get(row);
    if (hit) return hit;
    const built = fields(row).map((f) => {
      const raw = f.value === null || f.value === undefined ? "" : String(f.value);
      return {
        text: f.phone ? localPhone(digitsOnly(raw)) : normalise(raw),
        weight: f.weight ?? 1,
        code: !!f.code,
        phone: !!f.phone,
      };
    });
    cache.set(row, built);
    return built;
  };

  /** Score a row against already-split terms; 0 means "doesn't match". */
  const score = (row: T, terms: string[]): number => {
    const prepared = prepare(row);
    let total = 0;
    for (const term of terms) {
      const s = scoreTerm(term, prepared);
      if (s === 0) return 0;
      total += s;
    }
    return total;
  };

  return {
    /**
     * Matching rows, best first. `keepOrder` filters without re-ranking — for
     * lists whose own order is the point, like a sales history.
     */
    search<R extends T>(
      rows: readonly R[],
      query: string | null | undefined,
      opts?: { keepOrder?: boolean }
    ): R[] {
      const terms = queryTerms(query ?? "");
      if (terms.length === 0) return rows as R[];
      const scored: { row: R; s: number; i: number }[] = [];
      rows.forEach((row, i) => {
        const s = score(row, terms);
        if (s > 0) scored.push({ row, s, i });
      });
      if (!opts?.keepOrder) scored.sort((a, b) => b.s - a.s || a.i - b.i);
      return scored.map((x) => x.row);
    },
    matches(row: T, query: string): boolean {
      const terms = queryTerms(query);
      return terms.length === 0 || score(row, terms) > 0;
    },
  };
}
