/**
 * Multi-unit products — the one place unit arithmetic lives.
 * ─────────────────────────────────────────────────────────────────────────────
 * A pharmacy stocks Paracetamol by the box but sells whole boxes AND loose
 * packets out of them. Both draw down a single stock figure.
 *
 * THE RULE, restated everywhere it matters: stock is stored in BASE units.
 * `products.unit` names the base unit, `products.base_price` prices one of
 * them, `inventory.quantity` counts them. `product_units` rows are strictly
 * LARGER units layered on top, each carrying `factor` = how many base units
 * it contains.
 *
 * So the entire feature reduces to two multiplications:
 *   base = sold_quantity * factor      (what leaves the shelf)
 *   price = product.base_price * factor (unless overridden per unit)
 *
 * A product with no `product_units` rows yields exactly one sale unit — the
 * base — and every function here degenerates to today's behaviour. That is
 * intentional: single-unit shops must never see or pay for this feature.
 */

import type { Product, ProductUnit } from "@/types/database";

/**
 * A unit the user can pick at the till or on a stock form. Flattens the
 * base unit (which has no `product_units` row) and the configured larger
 * units into one shape so UI never branches on "is this the base".
 */
export type SaleUnit = {
  /** null for the base unit — matches what gets stamped on order_items. */
  code: string | null;
  /** Human label: "Packet", "Box". */
  name: string;
  /** Base units per one of these. Always 1 for the base unit. */
  factor: number;
  /** Resolved price for one of these, overrides applied. */
  price: number;
  /** Resolved cost for one of these. Derived — cost is only held per base unit. */
  cost: number;
  isBase: boolean;
  sellable: boolean;
};

/**
 * The minimum a product must expose for unit maths: its base unit label.
 *
 * Price is optional because the display helpers below don't need it, and the
 * inventory list only ever joins `products(name, unit)` — forcing it to
 * over-fetch just to format a stock figure would be the wrong trade.
 */
type ProductLike = Pick<Product, "unit"> &
  Partial<Pick<Product, "base_price" | "cost_price">>;

/** Title-case a raw unit slug for display: "each" -> "Each", "ml" -> "ml". */
export function formatBaseUnitName(unit: string): string {
  const known: Record<string, string> = {
    each: "Each",
    kg: "kg",
    g: "g",
    litre: "Litre",
    ml: "ml",
    pack: "Pack",
    box: "Box",
    dozen: "Dozen",
    unit: "Unit",
  };
  const trimmed = (unit ?? "").trim();
  if (!trimmed) return "Unit";
  return known[trimmed.toLowerCase()] ?? trimmed;
}

/**
 * Every unit this product can be handled in, smallest first.
 *
 * Index 0 is always the base unit, so callers that want "the smallest thing
 * we count" can take `[0]` without a null check. Inactive units are dropped —
 * deactivating a unit must stop it appearing at the till, but must NOT
 * invalidate the historical order lines stamped with its code.
 */
export function buildSaleUnits(
  product: ProductLike,
  units: ProductUnit[] | null | undefined
): SaleUnit[] {
  const base: SaleUnit = {
    code: null,
    name: formatBaseUnitName(product.unit),
    factor: 1,
    price: Number(product.base_price ?? 0) || 0,
    cost: Number(product.cost_price ?? 0) || 0,
    isBase: true,
    sellable: true,
  };

  const extras = (units ?? [])
    .filter((u) => u.is_active)
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order || a.factor - b.factor)
    .map<SaleUnit>((u) => ({
      code: u.code,
      name: u.name,
      factor: Number(u.factor),
      // A null price means "a box is just four packets" — the common case,
      // and the one that keeps a single price to maintain. An explicit
      // price is how a shop discounts the carton.
      price:
        u.price === null || u.price === undefined
          ? (Number(product.base_price ?? 0) || 0) * Number(u.factor)
          : Number(u.price),
      cost: (Number(product.cost_price ?? 0) || 0) * Number(u.factor),
      isBase: false,
      sellable: u.is_sellable,
    }));

  return [base, ...extras];
}

/** Units offerable at the till. Stock-only packaging is filtered out. */
export function sellableUnits(units: SaleUnit[]): SaleUnit[] {
  return units.filter((u) => u.sellable);
}

/** True when the product needs a unit picker anywhere in the UI. */
export function hasMultipleUnits(units: SaleUnit[]): boolean {
  return units.length > 1;
}

/** Find a unit by the code stamped on an order line / stock movement. */
export function findUnit(
  units: SaleUnit[],
  code: string | null | undefined
): SaleUnit | undefined {
  if (!code) return units.find((u) => u.isBase);
  return units.find((u) => u.code === code);
}

/**
 * The unit stock levels should be READ in. Falls back to the base unit, which
 * is what every single-unit product wants and what the app did before 00080.
 */
export function stockUnit(
  product: ProductLike,
  units: ProductUnit[] | null | undefined
): SaleUnit {
  const all = buildSaleUnits(product, units);
  const configured = (units ?? []).find((u) => u.is_stock_unit && u.is_active);
  return (
    (configured && all.find((u) => u.code === configured.code)) ?? all[0]
  );
}

/** The unit the till should preselect. Defaults to the base — a cashier
    ringing up one item shouldn't have to change anything. */
export function defaultSaleUnit(
  product: ProductLike,
  units: ProductUnit[] | null | undefined
): SaleUnit {
  const all = buildSaleUnits(product, units);
  const configured = (units ?? []).find(
    (u) => u.is_default_sale_unit && u.is_active && u.is_sellable
  );
  return (configured && all.find((u) => u.code === configured.code)) ?? all[0];
}

// ─── Conversion ─────────────────────────────────────────────────────────────

/** Sold/entered quantity → base units. The only direction that touches stock. */
export function toBaseQuantity(quantity: number, factor: number): number {
  return roundQty(quantity * factor);
}

/** Base units → a quantity expressed in `factor`-sized units. Fractional. */
export function fromBaseQuantity(baseQty: number, factor: number): number {
  if (!factor) return baseQty;
  return roundQty(baseQty / factor);
}

/**
 * Round to the 4 decimal places the numeric(12,4) stock columns hold, so
 * client-side previews match what the database will actually store and a
 * "0 left" reading never comes back as 0.0000000001.
 */
export function roundQty(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
}

/** Trim trailing zeros: 4.0000 -> "4", 4.5000 -> "4.5". */
export function formatQty(n: number): string {
  const rounded = roundQty(n);
  return Number.isInteger(rounded)
    ? rounded.toString()
    : rounded.toFixed(4).replace(/\.?0+$/, "");
}

// ─── Display ────────────────────────────────────────────────────────────────

export type StockBreakdown = {
  /** Whole stock units, e.g. 4 boxes. */
  whole: number;
  /** Base units left over, e.g. 1 packet. */
  remainder: number;
  unit: SaleUnit;
  baseUnitName: string;
};

/**
 * Split a base quantity the way the shop thinks about it: 17 packets with a
 * Box(4) stock unit is "4 boxes and 1 packet". This is the whole point of the
 * feature for a pharmacist doing a shelf count.
 *
 * Negative quantities (oversold, mid-correction) are left whole rather than
 * split — "-3 boxes 1 packet" reads as nonsense.
 */
export function splitStock(
  baseQty: number,
  product: ProductLike,
  units: ProductUnit[] | null | undefined
): StockBreakdown {
  const unit = stockUnit(product, units);
  const baseUnitName = formatBaseUnitName(product.unit);
  if (unit.isBase || unit.factor <= 1 || baseQty < 0) {
    return { whole: 0, remainder: roundQty(baseQty), unit, baseUnitName };
  }
  const whole = Math.floor(roundQty(baseQty) / unit.factor);
  const remainder = roundQty(baseQty - whole * unit.factor);
  return { whole, remainder, unit, baseUnitName };
}

/**
 * Primary stock reading, e.g. "5 Boxes", "4 Boxes 1 Packet", or plain
 * "20 Packets" for a single-unit product.
 */
export function formatStock(
  baseQty: number,
  product: ProductLike,
  units: ProductUnit[] | null | undefined
): string {
  const { whole, remainder, unit, baseUnitName } = splitStock(
    baseQty,
    product,
    units
  );
  if (unit.isBase || unit.factor <= 1 || baseQty < 0) {
    return `${formatQty(baseQty)} ${pluralise(baseUnitName, baseQty)}`;
  }
  if (whole === 0) {
    return `${formatQty(remainder)} ${pluralise(baseUnitName, remainder)}`;
  }
  if (remainder === 0) {
    return `${formatQty(whole)} ${pluralise(unit.name, whole)}`;
  }
  return `${formatQty(whole)} ${pluralise(unit.name, whole)} ${formatQty(
    remainder
  )} ${pluralise(baseUnitName, remainder)}`;
}

/**
 * The parenthetical that keeps the underlying count visible — "(20 Packets)".
 * Returns null for single-unit products, where repeating the same number in
 * two places would be noise.
 */
export function formatStockDetail(
  baseQty: number,
  product: ProductLike,
  units: ProductUnit[] | null | undefined
): string | null {
  const unit = stockUnit(product, units);
  if (unit.isBase || unit.factor <= 1) return null;
  const baseUnitName = formatBaseUnitName(product.unit);
  return `${formatQty(baseQty)} ${pluralise(baseUnitName, baseQty)}`;
}

/** "5 Boxes (20 Packets)" — the full one-line stock reading. */
export function formatStockFull(
  baseQty: number,
  product: ProductLike,
  units: ProductUnit[] | null | undefined
): string {
  const main = formatStock(baseQty, product, units);
  const detail = formatStockDetail(baseQty, product, units);
  return detail && detail !== main ? `${main} (${detail})` : main;
}

/**
 * Label a transacted quantity: "3 Packets", "1 Box".
 * `unitName` null/undefined means the base unit — i.e. a historical row.
 */
export function formatQtyWithUnit(
  quantity: number,
  unitName: string | null | undefined,
  fallbackBaseUnit: string
): string {
  const name = unitName?.trim() || formatBaseUnitName(fallbackBaseUnit);
  return `${formatQty(quantity)} ${pluralise(name, quantity)}`;
}

/**
 * Naive English pluralisation, deliberately conservative: it only adds an
 * "s"/"es" to alphabetic labels, so measurement abbreviations (kg, ml, g)
 * are left alone rather than becoming "kgs".
 */
export function pluralise(name: string, count: number): string {
  const n = Math.abs(count);
  if (n === 1) return name;
  if (!/^[A-Za-z][A-Za-z ]*$/.test(name)) return name;
  const lower = name.toLowerCase();
  if (["kg", "g", "ml", "litre", "each"].includes(lower)) {
    return lower === "litre" ? `${name}s` : name;
  }
  if (/(s|x|z|ch|sh)$/i.test(name)) return `${name}es`;
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
  return `${name}s`;
}

/** Slugify a user-typed unit label into the stable code stored on rows. */
export function toUnitCode(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}
