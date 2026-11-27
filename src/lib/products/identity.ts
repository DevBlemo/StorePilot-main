/**
 * Product identity: when two product names mean the same product.
 *
 * SKU and barcode are gone, so the name is the only thing that identifies a
 * product. Two checks hang off it:
 *
 *  - The name key (a fingerprint). Same key = same product, and the database
 *    refuses a second active product with it in one branch
 *    (uq_products_branch_name_key, migration 00098). productNameKey() below
 *    MUST stay identical to public.product_name_key() in that migration: the
 *    app uses it to explain a refusal before the database has to make one.
 *
 *  - Similar names. A likely typo or plural of an existing product. Never
 *    refused, only flagged, because "DOUBLE" and "DOUBLE WATERPROOF" are both
 *    real products and only a person can tell.
 *
 * Pure functions, no server imports: used by the import parser in the
 * browser and by the server actions alike.
 */

/**
 * The fingerprint. Capitals, spacing and punctuation don't count, "×" is "x",
 * and a size written "80 x 35" is the same as "80x35".
 *
 *   "Metal Shelf 80 × 35 × 180 CM" → "metal shelf 80x35x180 cm"
 *   "METAL-SHELF 80x35x180cm"      → "metal shelf 80x35x180cm"   (different:
 *                                     "cm" is joined on; caught as similar)
 */
export function productNameKey(name: string | null | undefined): string {
  const key = (name ?? "")
    .replace(/×/g, "x")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ");
  // The digit after the x is looked at, not used up, so "1 x 2 x 3" joins
  // fully in one pass.
  return key.replace(/(\d) ?x ?(?=\d)/g, "$1x").trim();
}

/** Every number in the name, in order of size. Sizes must match exactly. */
function numberSignature(key: string): string {
  return (key.match(/\d+/g) ?? []).sort().join(",");
}

/** Edit distance, giving up as soon as it is over `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Two different keys that probably name the same product: the same words in
 * another order, the same letters spaced differently, or a typo or plural.
 *
 * The numbers must be identical, so "DOUBLE 2M ROD" and "DOUBLE 3M ROD", or
 * "6 PIECE" and "7 PIECE", are never flagged. Very short names are only
 * flagged for reordering or spacing: one letter is too much of a short name.
 */
export function isSimilarKey(a: string, b: string): boolean {
  if (!a || !b || a === b) return false;
  if (numberSignature(a) !== numberSignature(b)) return false;

  const wordsA = a.split(" ");
  const wordsB = b.split(" ");
  if ([...wordsA].sort().join(" ") === [...wordsB].sort().join(" ")) return true;

  // One short word apart is a size range, not a typo: DOOR MAT S / L / XL.
  if (wordsA.length === wordsB.length) {
    const differing = wordsA
      .map((w, i) => [w, wordsB[i]] as const)
      .filter(([x, y]) => x !== y);
    if (
      differing.length === 1 &&
      (differing[0][0].length <= 2 || differing[0][1].length <= 2)
    ) {
      return false;
    }
  }

  const compactA = a.replace(/ /g, "");
  const compactB = b.replace(/ /g, "");
  if (compactA === compactB) return true;

  const longest = Math.max(compactA.length, compactB.length);
  const allowed = longest <= 4 ? 0 : longest <= 10 ? 1 : longest <= 20 ? 2 : 3;
  if (allowed === 0) return false;
  return editDistance(compactA, compactB, allowed) <= allowed;
}

export type ProductIdentity = {
  id: string;
  name: string;
  is_active: boolean;
};

export type NameMatches<T extends ProductIdentity> = {
  /** Same key and active: this name is taken. */
  exact: T[];
  /** Same key, but removed (archived): could be restored instead. */
  archived: T[];
  /** Active products whose names look like a typo or plural of this one. */
  similar: T[];
};

/**
 * Index a branch's products once so many names can be checked against it
 * (an import of hundreds of rows) without comparing every pair.
 */
export function indexProductNames<T extends ProductIdentity>(products: T[]) {
  const byKey = new Map<string, T[]>();
  const byNumbers = new Map<string, { key: string; product: T }[]>();

  for (const p of products) {
    const key = productNameKey(p.name);
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), p]);
    if (p.is_active) {
      const sig = numberSignature(key);
      byNumbers.set(sig, [...(byNumbers.get(sig) ?? []), { key, product: p }]);
    }
  }

  return (name: string, options: { excludeId?: string; limit?: number } = {}): NameMatches<T> => {
    const key = productNameKey(name);
    const empty: NameMatches<T> = { exact: [], archived: [], similar: [] };
    if (!key) return empty;

    const same = (byKey.get(key) ?? []).filter((p) => p.id !== options.excludeId);
    const similar: T[] = [];
    for (const candidate of byNumbers.get(numberSignature(key)) ?? []) {
      if (candidate.product.id === options.excludeId) continue;
      if (isSimilarKey(key, candidate.key)) similar.push(candidate.product);
      if (similar.length >= (options.limit ?? 5)) break;
    }

    return {
      exact: same.filter((p) => p.is_active),
      archived: same.filter((p) => !p.is_active),
      similar,
    };
  };
}

export type NameSuggestion<T extends ProductIdentity> = {
  product: T;
  /**
   *  same     — the name is taken; saving would be refused.
   *  removed  — a removed product had this name; it could be restored.
   *  similar  — a likely typo or plural of it; saving asks first.
   *  contains — the name has every word typed so far; worth a look.
   */
  match: "same" | "removed" | "similar" | "contains";
};

/**
 * Suggestions for a name as it is typed, strongest first. Built on the same
 * rules as the save-time check, so the list and the refusal never disagree.
 * Names only: a category or description containing the word is not a sign
 * the product already exists.
 */
export function buildNameSuggester<T extends ProductIdentity>(products: T[]) {
  const find = indexProductNames(products);
  const active = products
    .filter((p) => p.is_active)
    .map((p) => ({ product: p, key: productNameKey(p.name) }));

  return (typed: string, limit = 6): NameSuggestion<T>[] => {
    const key = productNameKey(typed);
    if (key.length < 2) return [];

    const out: NameSuggestion<T>[] = [];
    const seen = new Set<string>();
    const add = (product: T, match: NameSuggestion<T>["match"]) => {
      if (seen.has(product.id) || out.length >= limit) return;
      seen.add(product.id);
      out.push({ product, match });
    };

    const found = find(typed, { limit });
    found.exact.forEach((p) => add(p, "same"));
    found.archived.forEach((p) => add(p, "removed"));
    found.similar.forEach((p) => add(p, "similar"));

    // Every typed word appears in the name. A name that starts with what was
    // typed ranks first, then the shortest, which is the closest fit.
    const words = key.split(" ");
    active
      .filter((c) => words.every((w) => c.key.includes(w)))
      .sort(
        (a, b) =>
          Number(b.key.startsWith(key)) - Number(a.key.startsWith(key)) ||
          a.key.length - b.key.length
      )
      .forEach((c) => add(c.product, "contains"));

    return out;
  };
}
