/**
 * Catalogue search — matching products the way a person types.
 * ─────────────────────────────────────────────────────────────────────────────
 * This replaces a Postgres full-text search on `products.search_vector`, a
 * tsvector over the name and description. tsvector matching is whole-lexeme: `websearch_to_tsquery('Doo')` builds
 * the lexeme `doo`, which does NOT match a document containing `door`. So the
 * catalogue returned nothing until the user finished typing a whole word —
 * measured against the live catalogue, "bedsh" found 0 of 74 bedsheets and
 * "fluffy carp" found 0 of 26 carpets.
 *
 * Full-text search is the wrong tool for a type-ahead over short product
 * names. It is built for ranking prose by relevance, and it brings stemming,
 * stop words and word-order operators that all surprise someone who just
 * wants the rows containing what they typed. Substring matching is what a
 * catalogue search means.
 *
 * TWO RULES DO THE WORK
 *
 *   - Every term must match, but each may match a different field. "bedsheet
 *     king" finds "1 Bedsheet 2 Pillow Case (King)" even though no single
 *     field holds both words, and the phrase itself is nowhere in the row.
 *     This is what makes adding a word narrow the results rather than empty
 *     them.
 *   - Only fields a user can see and would type are searched: name,
 *     category, unit, description. Deliberately NOT the whole row —
 *     flattening everything would make `image_url` searchable, so typing
 *     "png" would return every product with a picture.
 */

import { createSearcher } from "@/lib/utils/ranked-search";

/** The searchable face of a product. Structural, so both the catalogue row
    type and the till's lighter shape satisfy it without casting. */
export type SearchableProduct = {
  name?: string | null;
  description?: string | null;
  unit?: string | null;
  categories?: { name: string } | null;
};

/**
 * Ranked: names starting with the query first, then names with a word
 * starting with it, then anything containing it. See
 * lib/utils/ranked-search.ts.
 */
const productSearcher = createSearcher<SearchableProduct>((p) => [
  { value: p.name, weight: 3 },
  { value: p.categories?.name, weight: 1 },
  { value: p.unit, weight: 0.5 },
  { value: p.description, weight: 0.5 },
]);

/** True when every term of the query matches somewhere in the product. */
export function productMatches(product: SearchableProduct, query: string): boolean {
  return productSearcher.matches(product, query);
}

/**
 * Filter and rank a catalogue by a raw query string. Returns the input array
 * unchanged when the query is empty, so an untouched search box costs nothing.
 */
export function searchProducts<T extends SearchableProduct>(
  rows: readonly T[],
  query: string | null | undefined
): readonly T[] {
  return productSearcher.search(rows, query) as T[];
}
