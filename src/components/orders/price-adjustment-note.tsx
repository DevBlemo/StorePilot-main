type PriceAdjustment = {
  original_unit_price?: number;
  agreed_unit_price?: number;
  discount_percent?: number | null;
  reason?: string | null;
};

/**
 * The audit trail of a negotiated price, as processCheckout stamped it on the
 * line: catalogue price, agreed price, and why. Who agreed it is the order's
 * cashier, shown in the order header.
 */
export function PriceAdjustmentNote({ metadata }: { metadata?: unknown }) {
  const meta = (metadata ?? {}) as {
    price_adjustment?: PriceAdjustment;
    price_mismatch?: { catalogue_unit_price?: number; charged_unit_price?: number };
  };
  const adj = meta.price_adjustment;
  const mismatch = meta.price_mismatch;
  if (!adj && !mismatch) return null;
  return (
    <>
      {adj && typeof adj.original_unit_price === "number" && typeof adj.agreed_unit_price === "number" && (
        <p className="mt-0.5 text-xs text-primary">
          Price negotiated: GH₵ {adj.original_unit_price.toFixed(2)} → GH₵{" "}
          {adj.agreed_unit_price.toFixed(2)}
          {typeof adj.discount_percent === "number" &&
            adj.discount_percent !== 0 &&
            (adj.discount_percent > 0
              ? ` (−${adj.discount_percent}%)`
              : ` (+${Math.abs(adj.discount_percent)}%)`)}
          {adj.reason && ` · “${adj.reason}”`}
        </p>
      )}
      {mismatch && typeof mismatch.catalogue_unit_price === "number" && (
        <p className="mt-0.5 text-xs text-warning">
          Charged below the catalogue price of GH₵{" "}
          {mismatch.catalogue_unit_price.toFixed(2)} without a recorded price change
        </p>
      )}
    </>
  );
}
