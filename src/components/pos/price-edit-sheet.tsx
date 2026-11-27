"use client";

import { useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertTriangle, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { pluralise } from "@/lib/units";
import {
  agreedUnitPrice,
  catalogueSubtotal,
  isUnusualPrice,
  lineBelowCost,
  type PriceMode,
} from "@/lib/pos/price-adjust";
import type { CartItem } from "@/stores/cart-store";

/**
 * Negotiate a line's price — a bottom sheet on phones, a centred card from
 * md up (positioning and motion live in globals.css under .sp-action-sheet).
 *
 * The cashier picks what the figure is for: one unit, all of this item, or the
 * whole sale. The window always says which, and shows what it comes to before
 * it can be applied. A cashier once typed GH₵ 360 meaning all 3 pillows when
 * the field meant one, and the sale went through at GH₵ 1,080.
 *
 * However it's typed, it becomes an agreed price per unit (lib/pos/price-adjust).
 * Lower than the catalogue price, the difference is booked as the line's
 * discount; higher, it is charged as the line's price. Never zero, and — unless
 * the person may see cost — never below cost.
 * The cost itself is never shown to someone who isn't allowed to see it;
 * they're told the price is "below the minimum allowed".
 *
 * The server repeats every one of these checks (processCheckout); this is
 * the friendly version, not the gate.
 */

// Negative lowers the price, positive raises it.
const QUICK_PERCENTS = [-20, -10, -5, 5, 10, 20] as const;

const money = (n: number) => `GH₵ ${n.toFixed(2)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function PriceEditSheet({
  item,
  open,
  onOpenChange,
  canSellBelowCost,
  saleItems,
  saleTotal,
  onApply,
  onApplySale,
}: {
  item: CartItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canSellBelowCost: boolean;
  /** Everything in the cart. More than one line offers "Whole sale". */
  saleItems: CartItem[];
  /** What the sale comes to now, tax included. */
  saleTotal: number;
  onApply: (agreed: number | null, reason: string | null) => void;
  onApplySale: (total: number | null, reason: string | null) => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="sp-action-sheet-overlay fixed inset-0 z-50 bg-[var(--overlay)] backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          className={cn(
            "sp-action-sheet fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col overflow-y-auto",
            "rounded-t-xl bg-background px-5 pt-3 shadow-2xl outline-none",
            "pb-[max(1.25rem,env(safe-area-inset-bottom))]",
            "md:w-full md:max-w-md md:rounded-xl md:px-7 md:pb-7 md:pt-6"
          )}
          // Typing a price is the whole point; land the cursor there. On a
          // phone that also raises the number pad straight away.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            document.getElementById("sp-agreed-price")?.focus();
          }}
        >
          {/* Keyed on the line so reopening for another item starts fresh. */}
          {item && (
            <PriceEditBody
              key={item.id}
              item={item}
              canSellBelowCost={canSellBelowCost}
              saleItems={saleItems}
              saleTotal={saleTotal}
              onApply={(agreed, reason) => {
                onApply(agreed, reason);
                onOpenChange(false);
              }}
              onApplySale={(total, reason) => {
                onApplySale(total, reason);
                onOpenChange(false);
              }}
            />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function PriceEditBody({
  item,
  canSellBelowCost,
  saleItems,
  saleTotal,
  onApply,
  onApplySale,
}: {
  item: CartItem;
  canSellBelowCost: boolean;
  saleItems: CartItem[];
  saleTotal: number;
  onApply: (agreed: number | null, reason: string | null) => void;
  onApplySale: (total: number | null, reason: string | null) => void;
}) {
  const catalogue = item.unit_price;
  const qty = item.quantity;
  const adjusted =
    item.agreed_unit_price !== null && item.agreed_unit_price !== undefined;
  const anyAdjusted = saleItems.some(
    (i) => i.agreed_unit_price !== null && i.agreed_unit_price !== undefined
  );
  const hasTax = saleItems.some((i) => i.tax_rate > 0);

  // Cashiers are usually told what the customer pays for the lot, so with more
  // than one of an item the field starts as the total for all of them.
  const [mode, setMode] = useState<PriceMode>(qty > 1 ? "all" : "each");
  const [value, setValue] = useState(
    adjusted ? round2((item.agreed_unit_price as number) * qty).toString() : ""
  );
  const [reason, setReason] = useState(item.price_reason ?? "");

  const unitName = (item.unit_name ?? item.base_unit_name ?? "unit").toLowerCase();
  // "each" is a unit of measure here, but it can't be counted in a sentence.
  const word = unitName === "each" ? "item" : unitName;
  const words = pluralise(word, qty);
  // "GH₵ 200.00 each", not "per each".
  const perUnit = unitName === "each" ? "each" : `per ${unitName}`;

  const modes: { key: PriceMode; label: string }[] = [
    { key: "each", label: qty > 1 ? `Each ${word}` : `This ${word}` },
    ...(qty > 1 ? [{ key: "all" as const, label: `All ${qty} ${words}` }] : []),
    ...(saleItems.length > 1 ? [{ key: "sale" as const, label: "Whole sale" }] : []),
  ];

  // The figure this mode's field is measured against, at catalogue prices.
  const usual =
    mode === "each"
      ? catalogue
      : mode === "all"
        ? catalogue * qty
        : catalogueSubtotal(saleItems);
  const fieldLabel =
    mode === "each"
      ? `Price for 1 ${word}`
      : mode === "all"
        ? `Total price for all ${qty} ${words}`
        : `Total price for the whole sale${hasTax ? ", before tax" : ""}`;

  const typed = value.trim() === "" ? null : Number(value);
  const usable = typed !== null && Number.isFinite(typed) && typed > 0;
  const below = usable ? lineBelowCost(mode, typed, item, saleItems) : null;

  let problem: string | null = null;
  if (typed !== null) {
    if (!usable) {
      problem = "Enter a price above zero.";
    } else if (below && !canSellBelowCost) {
      problem =
        mode === "sale"
          ? `That's below the minimum allowed price for ${below.name}.`
          : "That's below the minimum allowed price for this item.";
    }
  }
  const valid = usable && problem === null;

  const agreed = valid ? agreedUnitPrice(mode, typed, item, saleItems) : null;
  const unusual = agreed !== null ? isUnusualPrice(agreed, catalogue) : null;

  // This line, or every line, at the new price, before tax.
  const lineTotal = agreed !== null ? agreed * qty : 0;
  const newNet = mode === "sale" ? (valid ? typed : 0) : lineTotal;
  const baseForChange = mode === "sale" ? catalogueSubtotal(saleItems) : catalogue * qty;
  const change = valid ? baseForChange - newNet : 0; // Positive: money off.

  // The sale after this: other lines as they stand, plus this one's new total.
  const nextSaleTotal = !valid
    ? saleTotal
    : mode === "sale"
      ? Math.max(
          0,
          saleItems.reduce((sum, i) => {
            const net = agreedUnitPrice("sale", typed, i, saleItems) * i.quantity;
            return sum + net * (1 + i.tax_rate);
          }, 0) -
            // A discount already on the sale itself (redeemed points) stays.
            Math.max(
              0,
              saleItems.reduce((s, i) => s + i.total + i.tax_amount, 0) - saleTotal
            )
        )
      : Math.max(0, saleTotal - item.total - item.tax_amount + lineTotal * (1 + item.tax_rate));

  const applyLabel = !valid
    ? "Apply price"
    : mode === "sale"
      ? `Apply: whole sale ${money(newNet)}`
      : `Apply: ${qty} for ${money(lineTotal)}`;

  function focusField() {
    document.getElementById("sp-agreed-price")?.focus();
  }

  return (
    <>
      {/* Grab handle — the sheet's affordance on a phone. */}
      <div className="mx-auto mb-4 h-1.5 w-12 shrink-0 rounded-full bg-foreground/15 md:hidden" />

      <DialogPrimitive.Close
        className="absolute right-4 top-4 hidden rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:block"
        aria-label="Close"
      >
        <X className="h-4 w-4" />
      </DialogPrimitive.Close>

      <div className="text-center">
        <DialogPrimitive.Title className="text-xl font-bold tracking-tight text-foreground">
          Adjust price
        </DialogPrimitive.Title>
        <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{item.name}</span>
          {" · "}
          {qty > 1 ? `${qty} × ` : ""}
          {money(catalogue)} {perUnit}
        </DialogPrimitive.Description>
      </div>

      <form
        className="mt-5 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          const why = reason.trim() || null;
          if (mode === "sale") onApplySale(typed, why);
          // Typed per unit, it's a figure someone said out loud: two decimals.
          // Typed as a total, it stays exact so the total is what was agreed.
          else onApply(mode === "each" ? round2(typed) : (agreed as number), why);
        }}
      >
        {/* What the figure is for. Asked before it's typed, in plain words. */}
        {modes.length > 1 && (
          <div
            role="radiogroup"
            aria-label="What is this price for?"
            className="flex gap-1 rounded-full bg-muted p-1"
          >
            {modes.map((m) => (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={mode === m.key}
                onClick={() => {
                  // The typed number stays: picking "All 3" after typing 360
                  // means 360 was for all 3. That's the correction to make.
                  setMode(m.key);
                  focusField();
                }}
                className={cn(
                  "min-h-10 min-w-0 flex-1 rounded-full px-2 py-1.5 text-sm font-medium transition-colors",
                  mode === m.key
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}

        <div>
          <label
            htmlFor="sp-agreed-price"
            className="mb-1.5 block text-center text-sm font-medium text-foreground"
          >
            {fieldLabel}
          </label>
          <div
            className={cn(
              "flex h-16 items-center gap-2 rounded-full border-2 bg-background px-6 transition-colors focus-within:border-primary",
              problem ? "border-destructive focus-within:border-destructive" : "border-border"
            )}
          >
            <span className="text-lg font-semibold text-muted-foreground">GH₵</span>
            <input
              id="sp-agreed-price"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              placeholder={usual.toFixed(2)}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-invalid={!!problem}
              aria-describedby="sp-agreed-price-hint"
              className="sp-pill-field h-full min-w-0 flex-1 bg-transparent text-2xl font-bold tabular-nums text-foreground outline-none placeholder:text-muted-foreground/40 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
          </div>
          <p
            id="sp-agreed-price-hint"
            className={cn(
              "mt-2 min-h-5 px-4 text-center text-xs",
              problem ? "text-destructive" : "text-muted-foreground"
            )}
            aria-live="polite"
          >
            {problem ??
              (below
                ? `Below cost for ${below.name}`
                : `Usual price ${money(usual)}. Higher or lower is fine.`)}
          </p>
        </div>

        {/* The common negotiation steps, down and up, one tap each. */}
        <div className="flex flex-wrap justify-center gap-2">
          {QUICK_PERCENTS.map((p) => {
            const price = round2(usual * (1 + p / 100));
            const active = valid && Math.abs((typed as number) - price) < 0.005;
            return (
              <button
                key={p}
                type="button"
                onClick={() => setValue(price.toFixed(2))}
                className={cn(
                  "h-10 rounded-full border px-4 text-sm font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-muted text-foreground hover:border-primary/50"
                )}
              >
                {p < 0 ? `−${-p}%` : `+${p}%`}
              </button>
            );
          })}
        </div>

        {/* Far from the usual price, the way a mistake would be. */}
        {valid && unusual && (
          <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-subtle px-4 py-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div className="min-w-0 space-y-2">
              <p>
                {money(agreed as number)} {perUnit} is {unusual === "high" ? "well above" : "well below"} the
                usual {money(catalogue)}. Check this is right.
              </p>
              {mode === "each" && qty > 1 && unusual === "high" && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("all");
                    focusField();
                  }}
                  className="font-semibold underline"
                >
                  {money(typed as number)} is the total for all {qty}
                </button>
              )}
              {mode === "all" && unusual === "low" && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("each");
                    focusField();
                  }}
                  className="font-semibold underline"
                >
                  {money(typed as number)} is the price of each {word}
                </button>
              )}
            </div>
          </div>
        )}

        {/* What it comes to, every time, before it can be applied. */}
        {valid && (
          <div className="space-y-1 rounded-lg bg-muted px-5 py-3 text-sm">
            {mode === "sale" ? (
              saleItems.map((i) => {
                const each = agreedUnitPrice("sale", typed as number, i, saleItems);
                return (
                  <div key={i.id} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words text-muted-foreground">
                      {i.name} ({i.quantity} × {money(each)})
                    </span>
                    <span className="shrink-0 font-medium tabular-nums">
                      {money(each * i.quantity)}
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  {qty} × {money(agreed as number)} {perUnit}
                </span>
                <span className="font-semibold tabular-nums">{money(lineTotal)}</span>
              </div>
            )}
            {Math.abs(change) > 0.005 && (
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  {change > 0 ? "Discount in total" : "Above usual price in total"}
                </span>
                <span
                  className={cn(
                    "font-medium tabular-nums",
                    change > 0 ? "text-destructive" : "text-success"
                  )}
                >
                  {change > 0 ? "−" : "+"}
                  {money(Math.abs(change))}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-3 border-t border-border pt-1 text-base font-bold">
              <span>Sale total</span>
              <span className="tabular-nums">{money(nextSaleTotal)}</span>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="sp-price-reason" className="sr-only">
            Reason (optional)
          </label>
          <input
            id="sp-price-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
            placeholder="Reason (optional), e.g. bulk purchase"
            className="sp-pill-field h-14 w-full rounded-full border border-border bg-background px-6 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary"
          />
        </div>

        <button
          type="submit"
          disabled={!valid}
          className="h-14 w-full rounded-full bg-primary px-4 text-sm font-semibold uppercase tracking-wider text-primary-foreground transition-[opacity,transform] active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100"
        >
          {applyLabel}
        </button>

        {mode === "sale"
          ? anyAdjusted && (
              <button
                type="button"
                onClick={() => onApplySale(null, null)}
                className="mx-auto flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restore all usual prices
              </button>
            )
          : adjusted && (
              <button
                type="button"
                onClick={() => onApply(null, null)}
                className="mx-auto flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restore {money(catalogue)}
              </button>
            )}
      </form>
    </>
  );
}
