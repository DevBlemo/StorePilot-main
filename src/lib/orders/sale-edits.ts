import { methodLabel } from "@/lib/sales/report/data";

/**
 * One change in a 'sale_edited' activity record (migration 00096), and how to
 * say it in a sentence. Shared by the sale page and Settings → Audit Log so
 * they can't describe the same change differently.
 */
export type SaleChange = {
  item?: string | null;
  field:
    | "quantity"
    | "price"
    | "discount"
    | "removed"
    | "sale_discount"
    | "payment_added"
    | "payment_removed"
    | "payment_amount"
    | "payment_method";
  method?: string;
  from: number | string;
  to: number | string;
};

const money = (v: number | string) => `GH₵ ${Number(v).toFixed(2)}`;
const qty = (v: number | string) => String(Number(Number(v).toFixed(3)));

export function describeSaleChange(c: SaleChange): string {
  switch (c.field) {
    case "quantity":
      return `${c.item}: quantity from ${qty(c.from)} to ${qty(c.to)}`;
    case "price":
      return `${c.item}: price from ${money(c.from)} to ${money(c.to)}`;
    case "discount":
      return `${c.item}: discount from ${money(c.from)} to ${money(c.to)}`;
    case "removed":
      return `${c.item}: removed from the sale (quantity was ${qty(c.from)})`;
    case "sale_discount":
      return `Discount on the sale from ${money(c.from)} to ${money(c.to)}`;
    case "payment_added":
      return `${methodLabel(c.method ?? "")} payment of ${money(c.to)} added`;
    case "payment_removed":
      return `${methodLabel(c.method ?? "")} payment of ${money(c.from)} removed`;
    case "payment_amount":
      return `${methodLabel(c.method ?? "")} payment from ${money(c.from)} to ${money(c.to)}`;
    case "payment_method":
      return `Payment method from ${methodLabel(String(c.from))} to ${methodLabel(String(c.to))}`;
    default:
      return "Sale changed";
  }
}

/** The changes held in a 'sale_edited' record's new_values. */
export function saleChangesOf(values: unknown): SaleChange[] {
  const changes = (values as { changes?: unknown } | null | undefined)?.changes;
  return Array.isArray(changes) ? (changes as SaleChange[]) : [];
}
