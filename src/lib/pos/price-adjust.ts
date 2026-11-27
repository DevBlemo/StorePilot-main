/**
 * What a number typed into the till's Adjust price window means.
 * ─────────────────────────────────────────────────────────────────────────────
 * A cart line stores one thing: the agreed price of ONE unit. That is what
 * reports, receipts and the server all read. The window lets the cashier type
 * whichever figure they were actually told, and this turns it into that:
 *
 *   each  "GH₵ 120 each"             the agreed price itself
 *   all   "GH₵ 360 for all 3"        divided by the line's quantity
 *   sale  "GH₵ 1,000 for everything" every line scaled by the same factor
 *
 * "sale" is deliberately built from line prices and not the cart's sale-level
 * discount. Each line then goes through the same server checks (permission to
 * change prices, not below cost) and carries the same price_adjustment record
 * as any other changed price. A sale-level discount has none of that.
 *
 * Nothing is rounded here: GH₵ 100 for all 3 is 33.3333… each, and rounding it
 * to 33.33 would charge GH₵ 99.99, not the GH₵ 100 that was agreed.
 */

export type PriceMode = "each" | "all" | "sale";

export type PricedLine = {
  id: string;
  name: string;
  quantity: number;
  /** Catalogue price of one unit. */
  unit_price: number;
  tax_rate: number;
  cost_unit_price?: number | null;
};

/** The whole sale at catalogue prices, before tax. */
export function catalogueSubtotal(lines: readonly PricedLine[]): number {
  return lines.reduce((sum, l) => sum + l.unit_price * l.quantity, 0);
}

/** The agreed price of one unit of `line` when the typed figure is `value`. */
export function agreedUnitPrice(
  mode: PriceMode,
  value: number,
  line: PricedLine,
  lines: readonly PricedLine[]
): number {
  if (mode === "each") return value;
  if (mode === "all") return value / line.quantity;
  const base = catalogueSubtotal(lines);
  return base > 0 ? line.unit_price * (value / base) : line.unit_price;
}

/** The first line this would put below its cost, if any. */
export function lineBelowCost(
  mode: PriceMode,
  value: number,
  line: PricedLine,
  lines: readonly PricedLine[]
): PricedLine | null {
  const affected = mode === "sale" ? lines : [line];
  return (
    affected.find((l) => {
      const cost = l.cost_unit_price ?? null;
      return (
        cost !== null &&
        cost > 0 &&
        agreedUnitPrice(mode, value, l, lines) < cost - 0.005
      );
    }) ?? null
  );
}

/**
 * The figure is far from the usual price, in a way a typing mistake would be.
 * The till's own incident: GH₵ 360 meant for all 3, keyed as the price of each.
 */
export function isUnusualPrice(agreed: number, catalogue: number): "high" | "low" | null {
  if (!(catalogue > 0)) return null;
  if (agreed >= catalogue * 1.5) return "high";
  if (agreed <= catalogue * 0.5) return "low";
  return null;
}
