/**
 * The kinds of stock movement, as public.stock_movement_kind() (migration
 * 00100) names them, with the words an owner sees.
 */

export type MovementKind =
  | "sale"
  | "sale_corrected"
  | "sale_cancelled"
  | "refund"
  | "customer_return"
  | "received"
  | "opening_stock"
  | "damage"
  | "theft"
  | "count_short"
  | "count_over"
  | "till_shortfall"
  | "transfer_in"
  | "transfer_out"
  | "production_in"
  | "production_out"
  | "entry_mistake"
  | "cleared"
  | "other"
  | "unrecorded";

export const KIND_LABEL: Record<MovementKind, string> = {
  sale: "Sold",
  sale_corrected: "Sale corrected",
  sale_cancelled: "Sale cancelled",
  refund: "Refunded",
  customer_return: "Customer return",
  received: "Stock received",
  opening_stock: "Opening stock",
  damage: "Damaged or expired",
  theft: "Missing or stolen",
  count_short: "Count: less than recorded",
  count_over: "Count: more than recorded",
  till_shortfall: "Sold more than recorded",
  transfer_in: "From another branch",
  transfer_out: "To another branch",
  production_in: "Made in production",
  production_out: "Used in production",
  entry_mistake: "Entry mistake fixed",
  cleared: "Written off",
  other: "Other change",
  unrecorded: "No record of why",
};

/** Kinds that need a second look, for colouring. */
export const KIND_TONE: Record<MovementKind, "neutral" | "in" | "out" | "warn" | "danger"> = {
  sale: "out",
  sale_corrected: "warn",
  sale_cancelled: "warn",
  refund: "warn",
  customer_return: "in",
  received: "in",
  opening_stock: "in",
  damage: "danger",
  theft: "danger",
  count_short: "danger",
  count_over: "warn",
  till_shortfall: "warn",
  transfer_in: "in",
  transfer_out: "out",
  production_in: "in",
  production_out: "out",
  entry_mistake: "warn",
  cleared: "warn",
  other: "neutral",
  unrecorded: "danger",
};

/** Groups offered in the movement filter. */
export const KIND_GROUPS: { key: string; label: string; kinds: MovementKind[] }[] = [
  { key: "sales", label: "Sales", kinds: ["sale", "sale_corrected"] },
  { key: "received", label: "Stock received", kinds: ["received", "opening_stock", "production_in", "transfer_in"] },
  { key: "returns", label: "Returns, refunds and cancellations", kinds: ["refund", "sale_cancelled", "customer_return"] },
  { key: "losses", label: "Losses (damage, theft, short counts)", kinds: ["damage", "theft", "count_short"] },
  { key: "hand", label: "Changed by hand", kinds: ["entry_mistake", "cleared", "other", "count_over", "till_shortfall", "transfer_out", "production_out"] },
  { key: "unrecorded", label: "No record of why", kinds: ["unrecorded"] },
];

/**
 * The same classification as public.stock_movement_kind() (migration 00100),
 * for when stock records are read directly rather than through a report.
 * Keep the two in step.
 */
export function movementKindOf(reason: string, notes: string | null | undefined, qty: number): MovementKind {
  const n = notes ?? "";
  if (reason === "other" && n.startsWith("Sale - Order ")) return "sale";
  if (n.startsWith("Sale corrected - sale ")) return "sale_corrected";
  if (reason === "return" && n.startsWith("Order cancelled - ")) return "sale_cancelled";
  if (reason === "return" && n.startsWith("Refund - Order ")) return "refund";
  if (reason === "return") return "customer_return";
  if (reason === "count_correction" && (/^Sold .* more than recorded stock at the till/.test(n) || n.startsWith("Recorded stock was short by "))) return "till_shortfall";
  if (reason === "count_correction") return qty < 0 ? "count_short" : "count_over";
  if (reason === "received" && (n === "Opening stock from product import" || n === "Initial stock at product creation")) return "opening_stock";
  if (reason === "received") return "received";
  if (["damage", "theft", "transfer_in", "transfer_out", "production_in", "production_out"].includes(reason)) return reason as MovementKind;
  if (n.startsWith("Entry mistake")) return "entry_mistake";
  if (n.startsWith("Stock cleared")) return "cleared";
  return "other";
}

/** The 8-character sale reference a movement's notes carry, lower case. */
export function orderRefOf(notes: string | null | undefined): string | null {
  const m = (notes ?? "").match(/(?:Order|sale) ([0-9A-Fa-f]{8})/);
  return m ? m[1].toLowerCase() : null;
}
