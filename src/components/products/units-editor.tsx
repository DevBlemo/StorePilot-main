"use client";

import { useEffect, useRef, useState } from "react";
import { Boxes, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { ProductUnitDraft } from "@/hooks/use-product-units";
import { formatBaseUnitName, formatQty, pluralise } from "@/lib/units";

/** Offered as one-tap chips. All words — nothing here can be read as a count. */
const COMMON_PACK_NAMES = [
  "Box",
  "Carton",
  "Pack",
  "Dozen",
  "Strip",
  "Bag",
  "Crate",
];

/**
 * Opening stock, entered right beside the pack that the shop counts in.
 *
 * Create mode only — once a product exists, stock moves through Inventory
 * where each change is audited per branch. Passing this in from the parent
 * rather than holding it here keeps ONE piece of opening-stock state on the
 * form: the field on the pack row and the field in the Opening stock section
 * are two views of the same number, never two numbers that can disagree.
 */
export type OpeningStockBinding = {
  quantity: string;
  /** Reports the figure AND which pack it was counted in, together. */
  onChange: (quantity: string, unitName: string) => void;
};

interface UnitsEditorProps {
  units: ProductUnitDraft[];
  onChange: (next: ProductUnitDraft[]) => void;
  /** The product's base unit slug — the smallest thing it's counted in. */
  baseUnit: string;
  /** Price of one base unit; drives the derived pack price preview. */
  basePrice: number;
  /**
   * Two-way binding to the form's own Cost/Selling Price fields.
   *
   * The pack rows can drive those fields (type a box cost, get the per-unit
   * cost) as well as read them. Held by the parent rather than duplicated
   * here so there is one cost and one price on the form, not a second pair
   * that can disagree with the first.
   */
  pricing: {
    baseCost: number;
    onBaseCost: (value: string) => void;
    onBasePrice: (value: string) => void;
  };
  /** Present in create mode only. See OpeningStockBinding. */
  opening?: OpeningStockBinding;
  disabled?: boolean;
}

/**
 * Pack-size editor — "1 Box contains 4 Packets".
 *
 * Collapsed to a single button until the user needs it. That's deliberate:
 * the overwhelming majority of items in a shop are sold one way, and the
 * product form must not grow a pharmacy's complexity for a bottle of Coke.
 *
 * Two labelled fields define the pack; the panel underneath shows the whole
 * calculation worked out in longhand, because the people configuring this are
 * shopkeepers, not engineers — they need to see 5 × 4 = 20 before they trust
 * that selling a box and selling a loose one draw on the same shelf.
 */
export function UnitsEditor({
  units,
  onChange,
  baseUnit,
  basePrice,
  pricing,
  opening,
  disabled,
}: UnitsEditorProps) {
  const baseName = formatBaseUnitName(baseUnit);
  const baseCost = pricing.baseCost;
  const empty = units.length === 0;

  /**
   * The pack the shop counts stock in, and therefore the only row that gets
   * an opening-stock field. Tying it to that toggle keeps the answer
   * unambiguous when a product has both a Box and a Carton — you count in
   * one of them, not both.
   */
  const stockRow = units.find(
    (u) => u.is_stock_unit && u.name.trim() && Number(u.factor) > 1
  );
  const openingQty = Number(opening?.quantity ?? "") || 0;

  function add() {
    onChange([
      ...units,
      {
        name: "",
        factor: 0,
        price: null,
        // First pack added becomes both how stock reads and what the till
        // preselects — the pharmacy case ("we stock and sell by the box").
        // Both are one tap to change.
        is_stock_unit: units.length === 0,
        is_default_sale_unit: false,
        is_sellable: true,
      },
    ]);
  }

  function patch(idx: number, p: Partial<ProductUnitDraft>) {
    onChange(units.map((u, i) => (i === idx ? { ...u, ...p } : u)));
  }

  /** Flags that at most one row may hold — flipping one clears the rest. */
  function setExclusive(
    idx: number,
    key: "is_stock_unit" | "is_default_sale_unit",
    value: boolean
  ) {
    onChange(
      units.map((u, i) => ({ ...u, [key]: i === idx ? value : false }))
    );
  }

  function remove(idx: number) {
    onChange(units.filter((_, i) => i !== idx));
  }

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Label className="text-base flex items-center gap-2">
            <Boxes className="h-4 w-4" /> Pack sizes
          </Label>
          <p className="text-xs text-muted-foreground mt-1">
            Add a bigger unit if you buy or sell this item by the box, carton
            or pack. Stock stays counted in your base unit (
            <span className="font-medium text-foreground">{baseName}</span>)
            behind the scenes, so selling either way stays in sync.
          </p>
        </div>
      </div>

      {empty ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={add}
          disabled={disabled}
        >
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Add a pack size
        </Button>
      ) : (
        <div className="space-y-3">
          {units.map((u, idx) => {
            const factor = Number(u.factor) || 0;
            const derivedPrice = basePrice * factor;
            const effectivePrice =
              u.price === null || u.price === undefined
                ? derivedPrice
                : Number(u.price);
            const label = u.name.trim() || "Pack";

            return (
              <div
                key={idx}
                className="space-y-2.5 rounded-md border bg-background p-3"
              >
                {/*
                  Two clearly LABELLED fields, not a fill-in-the-blank
                  sentence. The sentence form read as "1 [_] contains [_]",
                  which primed people to type a number into the name — and
                  once the name is "5", every label downstream ("Price per 5",
                  "Show stock in 5") turns into nonsense.
                */}
                <div className="flex items-start justify-between gap-2">
                  <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-xs">
                        What is the bigger unit called?
                      </Label>
                      <Input
                        value={u.name}
                        onChange={(e) => patch(idx, { name: e.target.value })}
                        placeholder="Box"
                        className="h-9"
                        disabled={disabled}
                      />
                      {/* One tap beats typing, and every chip is a word — so
                          the "name" field can't be mistaken for a number. */}
                      {!u.name.trim() && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {COMMON_PACK_NAMES.map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              onClick={() => patch(idx, { name: suggestion })}
                              disabled={disabled}
                              className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                            >
                              {suggestion}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs">
                        How many {pluralise(baseName, 2).toLowerCase()} in 1{" "}
                        {label.toLowerCase()}?
                      </Label>
                      <Input
                        type="number"
                        min="2"
                        step="1"
                        value={u.factor || ""}
                        onChange={(e) =>
                          patch(idx, {
                            factor: parseFloat(e.target.value) || 0,
                          })
                        }
                        placeholder="4"
                        className="h-9"
                        disabled={disabled}
                      />
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="mt-5 h-10 w-10 shrink-0 text-muted-foreground sm:h-8 sm:w-8"
                    onClick={() => remove(idx)}
                    disabled={disabled}
                    aria-label="Remove pack size"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>

                {/* The sentence now REPORTS what was entered instead of
                    asking for it — so a wrong entry reads back as obviously
                    wrong before the form is ever submitted. */}
                {u.name.trim() && factor > 1 && (
                  <p className="rounded bg-muted/60 px-2.5 py-1.5 text-xs text-foreground">
                    1 {label} = {formatQty(factor)}{" "}
                    {pluralise(baseName, factor).toLowerCase()}
                  </p>
                )}

                {/* Opening stock, asked in the unit they just defined —
                    "how many boxes", not "how many each". Only on the row
                    the shop counts in, so two packs can't both claim to hold
                    the count. */}
                {opening && stockRow === u && factor > 1 && (
                  <div className="space-y-1">
                    <Label className="text-xs">
                      How many {pluralise(label, 2).toLowerCase()} do you have
                      in stock?
                    </Label>
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      value={opening.quantity}
                      onChange={(e) =>
                        opening.onChange(e.target.value, label)
                      }
                      placeholder="0"
                      className="h-9"
                      disabled={disabled}
                    />
                  </div>
                )}

                {/*
                  Buy-by-the-box pricing, entered in the unit the invoice is
                  written in. A wholesaler is quoted "GH₵ 400 a box"; making
                  them divide by four before they can type it is both a chore
                  and a rounding error waiting to happen.

                  Nothing here changes what gets STORED — cost_price and
                  base_price stay per base unit, which is what COGS, reports,
                  valuation and the admin console all read. These fields just
                  work the division backwards.
                */}
                {factor > 1 && (
                  <PackPricing
                    label={label}
                    baseName={baseName}
                    factor={factor}
                    baseCost={baseCost}
                    basePrice={basePrice}
                    onBaseCost={pricing.onBaseCost}
                    onBasePrice={pricing.onBasePrice}
                    ownPrice={u.price ?? null}
                    onOwnPrice={(v) => patch(idx, { price: v })}
                    disabled={disabled}
                  />
                )}

                {factor > 1 && (
                  <p className="text-xs text-muted-foreground">
                    Selling 1 {label.toLowerCase()} takes{" "}
                    <span className="font-medium text-foreground">
                      {formatQty(factor)}{" "}
                      {pluralise(baseName, factor).toLowerCase()}
                    </span>{" "}
                    off stock
                    {effectivePrice > 0 && (
                      <> and charges GH₵ {effectivePrice.toFixed(2)}</>
                    )}
                    .
                  </p>
                )}

                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="flex items-center gap-2 text-xs">
                    <Switch
                      checked={u.is_sellable ?? true}
                      onCheckedChange={(v) => patch(idx, { is_sellable: v })}
                      disabled={disabled}
                    />
                    <span>Can be sold as a {label.toLowerCase()}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <Switch
                      checked={u.is_stock_unit ?? false}
                      onCheckedChange={(v) =>
                        setExclusive(idx, "is_stock_unit", v)
                      }
                      disabled={disabled}
                    />
                    <span>Show stock in {pluralise(label, 2).toLowerCase()}</span>
                  </label>
                  {(u.is_sellable ?? true) && (
                    <label className="flex items-center gap-2 text-xs">
                      <Switch
                        checked={u.is_default_sale_unit ?? false}
                        onCheckedChange={(v) =>
                          setExclusive(idx, "is_default_sale_unit", v)
                        }
                        disabled={disabled}
                      />
                      <span>Default at the till</span>
                    </label>
                  )}
                </div>
              </div>
            );
          })}

          {/*
            The sums, written out longhand.

            Shopkeepers are being asked to trust that selling a box and selling
            a loose one draw down the same shelf. A summary that only NAMES the
            units ("sells as each or box") asks for that trust without earning
            it. Showing 5 × 4 = 20, with the multiplication on its own line the
            way it would be on paper, earns it — and it catches a mistyped pack
            size before it becomes a wrong stock figure.
          */}
          <div className="rounded-md border bg-muted/40 p-3 text-xs">
            <p className="font-medium text-foreground">How this adds up</p>

            {/* Stock — create mode only, and only once there's a figure. */}
            {opening && stockRow && openingQty > 0 && (
              <div className="mt-2 space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">
                    Stock you have
                  </span>
                  <span>
                    {formatQty(openingQty)}{" "}
                    {pluralise(
                      stockRow.name.trim(),
                      openingQty
                    ).toLowerCase()}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">
                    Each {stockRow.name.trim().toLowerCase()} holds
                  </span>
                  <span>
                    × {formatQty(Number(stockRow.factor))}{" "}
                    {pluralise(
                      baseName,
                      Number(stockRow.factor)
                    ).toLowerCase()}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 border-t pt-1 font-medium text-foreground">
                  <span>Total stock</span>
                  <span>
                    {formatQty(openingQty * Number(stockRow.factor))}{" "}
                    {pluralise(
                      baseName,
                      openingQty * Number(stockRow.factor)
                    ).toLowerCase()}
                  </span>
                </div>
              </div>
            )}

            {/*
              Cost and price side by side, per unit. Kept as a table rather
              than a price list because the number a shop actually wants to
              check is the gap between the two columns — a bulk discount that
              quietly prices a box below what it cost is the mistake this is
              here to catch.
            */}
            <div className="mt-3">
              <div className="flex items-center justify-between gap-3 text-[10px] uppercase tracking-wide text-muted-foreground">
                <span>You can sell it as</span>
                <span className="flex gap-4">
                  <span className="w-16 text-right">Cost</span>
                  <span className="w-16 text-right">Price</span>
                  <span className="w-16 text-right">Profit</span>
                </span>
              </div>
              <div className="mt-1 space-y-1">
                <PriceRow
                  label={`1 ${baseName}`}
                  cost={baseCost}
                  price={basePrice}
                />
                {units
                  .filter((u) => (u.is_sellable ?? true) && u.name.trim())
                  .map((u, idx) => {
                    const factor = Number(u.factor) || 0;
                    return (
                      <PriceRow
                        key={idx}
                        label={
                          factor > 0
                            ? `1 ${u.name.trim()} = ${formatQty(factor)} ${pluralise(
                              baseName,
                              factor
                            ).toLowerCase()}`
                            : `1 ${u.name.trim()}`
                        }
                        cost={baseCost * factor}
                        price={
                          u.price === null || u.price === undefined
                            ? basePrice * factor
                            : Number(u.price)
                        }
                      />
                    );
                  })}
              </div>
            </div>

            {/* What each sale does to the shelf. The reassurance that the two
                ways of selling can't drift apart. */}
            {units.some((u) => u.name.trim() && Number(u.factor) > 1) && (
              <div className="mt-3 space-y-0.5 border-t pt-2 text-muted-foreground">
                <p>
                  Sell 1 {baseName.toLowerCase()} → 1{" "}
                  {baseName.toLowerCase()} comes off stock.
                </p>
                {units
                  .filter(
                    (u) =>
                      (u.is_sellable ?? true) &&
                      u.name.trim() &&
                      Number(u.factor) > 1
                  )
                  .map((u, idx) => (
                    <p key={idx}>
                      Sell 1 {u.name.trim().toLowerCase()} →{" "}
                      {formatQty(Number(u.factor))}{" "}
                      {pluralise(baseName, Number(u.factor)).toLowerCase()}{" "}
                      come off stock.
                    </p>
                  ))}
              </div>
            )}

            {basePrice <= 0 && (
              <p className="mt-2 text-[11px] text-warning">
                No selling price yet. Type one either in Selling Price above
                (per {baseName.toLowerCase()}) or as a price per pack — each
                fills in the other.
              </p>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={add}
            disabled={disabled}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Add another
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Validate a draft set the way the DB constraints will. Returns the first
 * problem in plain language, or null when the set is saveable.
 */
export function validateUnitDrafts(
  units: ProductUnitDraft[],
  baseUnit: string
): string | null {
  const baseName = formatBaseUnitName(baseUnit);
  const seen = new Set<string>();

  for (const u of units) {
    const name = u.name.trim();
    if (!name) return "Give every pack size a name, or remove the empty row.";
    // The single most likely mistake: typing the pack SIZE into the pack
    // NAME. Caught by name rather than left to the "more than 1" message,
    // which would point at the wrong field entirely.
    if (/^[\d.,\s]+$/.test(name)) {
      return `"${name}" isn't a name — call the bigger unit something like Box or Carton, and put the number of ${pluralise(
        baseName,
        2
      ).toLowerCase()} in the field beside it.`;
    }
    if (name.toLowerCase() === baseName.toLowerCase()) {
      return `"${name}" is already the item's own unit — a pack size has to be something bigger.`;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) return `You've added "${name}" twice.`;
    seen.add(key);

    const factor = Number(u.factor);
    if (!Number.isFinite(factor) || factor <= 1) {
      return `Say how many ${pluralise(
        baseName,
        2
      ).toLowerCase()} are in 1 ${name.toLowerCase()} — it has to be more than 1.`;
    }
    if (u.price !== null && u.price !== undefined && Number(u.price) < 0) {
      return `The price for a ${name.toLowerCase()} can't be negative.`;
    }
  }

  // A set where nothing is sellable is deliberately allowed: goods that
  // arrive by the carton but only ever leave by the packet are a real
  // pharmacy case, not a mis-toggle.
  return null;
}

/**
 * Cost and price for one pack, entered in the pack's own terms.
 *
 * Every figure the rest of the app reads is per BASE unit. A wholesaler,
 * though, is quoted per box — "GH₵ 400 a carton of four" — so this block runs
 * the arithmetic backwards for them: type 400 against a box of 4 and
 * products.cost_price becomes 100. Nothing about the stored shape changes,
 * which is why inventory valuation, COGS, reports and the admin console all
 * carry on reading exactly what they read before.
 *
 * Cost is always strictly proportional — there is no per-pack cost column,
 * and there shouldn't be: a box costing more per unit than its contents is a
 * data-entry error, not a business model.
 *
 * Price is not. Shops discount by the carton, so `product_units.price` can
 * hold an independent figure. That's behind an explicit toggle rather than
 * inferred from "the number doesn't match", because inferring it would turn
 * every rounding artefact into a silent price override.
 */
function PackPricing({
  label,
  baseName,
  factor,
  baseCost,
  basePrice,
  onBaseCost,
  onBasePrice,
  ownPrice,
  onOwnPrice,
  disabled,
}: {
  label: string;
  baseName: string;
  factor: number;
  baseCost: number;
  basePrice: number;
  onBaseCost: (value: string) => void;
  onBasePrice: (value: string) => void;
  /** null = priced as factor × the base price. */
  ownPrice: number | null;
  onOwnPrice: (value: number | null) => void;
  disabled?: boolean;
}) {
  /**
   * What the user literally typed, kept until they leave the field.
   *
   * Without this the input fights them: typing "100" against a factor of 3
   * stores 33.3333 and the field immediately redraws as "99.9999". Holding
   * the raw text means the box shows what was typed while the stored value
   * carries the full precision underneath.
   */
  const [costDraft, setCostDraft] = useState<string | null>(null);
  const [priceDraft, setPriceDraft] = useState<string | null>(null);

  /**
   * The last figures typed here in PACK terms, and the pack size they were
   * typed against.
   *
   * Correcting a box from 4 to 5 shouldn't restate a GH₵ 400 invoice as
   * GH₵ 500 — the 400 is the fact, the per-unit cost is the derivation. The
   * effect below re-runs the division so the pack figure survives the edit.
   */
  const entered = useRef<{
    cost: number | null;
    price: number | null;
    /** Whether the recorded price was driving the base price when typed. */
    priceDroveBase: boolean;
    factor: number;
  }>({ cost: null, price: null, priceDroveBase: true, factor });

  const packCost = baseCost * factor;
  const packPrice = ownPrice ?? basePrice * factor;
  const lockedToBase = ownPrice === null;


  useEffect(() => {
    const prev = entered.current;
    if (prev.factor === factor || !(factor > 0) || !(prev.factor > 0)) {
      entered.current = { ...prev, factor };
      return;
    }
    // Only re-derive while the pack figure is still the one in force. If the
    // per-unit field has since been edited directly, that edit is the newer
    // intent and re-applying a stale pack figure would silently undo it.
    const stillInForce = (recorded: number | null, current: number) =>
      recorded !== null && Math.abs(current * prev.factor - recorded) < 0.005;

    if (stillInForce(prev.cost, baseCost)) {
      onBaseCost(String(roundMoney((prev.cost as number) / factor)));
    }
    if (prev.priceDroveBase && stillInForce(prev.price, basePrice)) {
      onBasePrice(String(roundMoney((prev.price as number) / factor)));
    }
    entered.current = { ...prev, factor };
    // Deliberately keyed on factor alone: this is a reaction to the pack size
    // changing, not to every price keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [factor]);

  const money = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "0.00");

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-2.5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">
            Cost per {label.toLowerCase()}{" "}
            <span className="text-muted-foreground">(what you pay)</span>
          </Label>
          <Input
            type="number"
            min="0"
            step="0.01"
            value={costDraft ?? (packCost > 0 ? money(packCost) : "")}
            onChange={(e) => {
              setCostDraft(e.target.value);
              const parsed = parseFloat(e.target.value);
              const empty = e.target.value === "" || !Number.isFinite(parsed);
              entered.current.cost = empty ? null : parsed;
              onBaseCost(empty ? "" : String(roundMoney(parsed / factor)));
            }}
            onBlur={() => setCostDraft(null)}
            placeholder="0.00"
            className="h-9"
            disabled={disabled}
          />
          <p className="text-[11px] text-muted-foreground">
            = GH₵ {money(baseCost)} per {baseName.toLowerCase()}
          </p>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">
            Price per {label.toLowerCase()}{" "}
            <span className="text-muted-foreground">(what you charge)</span>
          </Label>
          <Input
            type="number"
            min="0"
            step="0.01"
            value={priceDraft ?? (packPrice > 0 ? money(packPrice) : "")}
            onChange={(e) => {
              setPriceDraft(e.target.value);
              const parsed = parseFloat(e.target.value);
              const empty = e.target.value === "" || !Number.isFinite(parsed);
              entered.current.price = empty ? null : parsed;
              // Captured here, in the handler, where the lock state is known
              // for certain — a factor change later needs to know whether
              // this figure was driving the base price or standing alone.
              entered.current.priceDroveBase = lockedToBase;
              if (lockedToBase) {
                // Locked: the pack price IS factor × the base price, so
                // typing here sets the base and both stay consistent.
                onBasePrice(empty ? "" : String(roundMoney(parsed / factor)));
              } else {
                onOwnPrice(empty ? null : parsed);
              }
            }}
            onBlur={() => setPriceDraft(null)}
            placeholder="0.00"
            className="h-9"
            disabled={disabled}
          />
          <p className="text-[11px] text-muted-foreground">
            {lockedToBase
              ? `= GH₵ ${money(basePrice)} per ${baseName.toLowerCase()}`
              : `${baseName} is priced separately at GH₵ ${money(basePrice)}`}
          </p>
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs">
        <Switch
          checked={!lockedToBase}
          onCheckedChange={(on) =>
            // Seed the override from whatever is on screen, so flipping the
            // toggle never blanks a price the user already entered.
            onOwnPrice(on ? roundMoney(packPrice) : null)
          }
          disabled={disabled}
        />
        <span>
          Give the {label.toLowerCase()} its own price (a bulk discount)
        </span>
      </label>
    </div>
  );
}

/** Currency precision. Prices are numeric(12,4); 4dp is the honest limit. */
function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

/** One line of the cost/price/profit summary. */
function PriceRow({
  label,
  cost,
  price,
}: {
  label: string;
  cost: number;
  price: number;
}) {
  const profit = price - cost;
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0 truncate text-muted-foreground">{label}</span>
      <span className="flex shrink-0 gap-4 tabular-nums">
        <span className="w-16 text-right text-muted-foreground">
          {cost.toFixed(2)}
        </span>
        <span className="w-16 text-right">{price.toFixed(2)}</span>
        {/* Red the moment a pack is priced under what it cost — the failure
            mode of typing a bulk discount into the wrong box. */}
        <span
          className={
            profit < 0
              ? "w-16 text-right font-medium text-destructive"
              : "w-16 text-right text-muted-foreground"
          }
        >
          {profit.toFixed(2)}
        </span>
      </span>
    </div>
  );
}
