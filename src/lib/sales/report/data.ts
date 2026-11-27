import type { SupabaseClient } from "@supabase/supabase-js";
import { applyOrderFilters, type OrderFilters } from "@/hooks/use-orders";

/**
 * The sales report, as data.
 * ─────────────────────────────────────────────────────────────────────────────
 * One fetch and one set of sums feed both the Excel and the PDF, so the two
 * files can never disagree about a figure.
 *
 * What counts, and why:
 *
 *   Sales are completed and refunded orders: both were real sales, and a
 *   refund is shown as money going back out rather than by hiding the sale.
 *   Cancelled (voided) sales were mistakes; they are listed with their
 *   reason but counted in nothing.
 *
 *   Payments are what actually came in: completed payments on those sales.
 *   A payment cancelled along with its sale is excluded. Refunds are their
 *   own line, by the method the money went back by.
 */

export const MAX_REPORT_ORDERS = 10_000;
const PAGE = 1000;

export type ReportPayment = {
  method: string;
  amount: number;
  status: string;
  created_at: string;
  provider_data: Record<string, unknown> | null;
};

export type ReportItem = {
  product_name: string;
  quantity: number;
  unit_name: string | null;
  unit_price: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
};

export type ReportOrder = {
  id: string;
  created_at: string;
  status: string;
  source: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  balance_due?: number | null;
  notes: string | null;
  order_items: ReportItem[];
  payments: ReportPayment[];
  customers: { name: string; phone: string | null; email: string | null } | null;
  profiles: { first_name: string; last_name: string } | null;
  branches: { name: string } | null;
};

const SELECT = `*,
  order_items(product_name, quantity, unit_name, unit_price, discount_amount, tax_amount, total_amount),
  payments(method, amount, status, created_at, provider_data),
  customers(name, phone, email),
  profiles!orders_cashier_id_fkey(first_name, last_name),
  branches(name)`;

/**
 * Every order the Sales page filters match, in full, newest first. Paged,
 * because a busy shop's month is more than one response. When the list is
 * narrowed by a search, `onlyIds` limits the report to what the list shows.
 */
export async function fetchReportOrders(
  supabase: SupabaseClient,
  filters: Omit<OrderFilters, "search">,
  onlyIds?: string[]
): Promise<{ orders: ReportOrder[]; truncated: boolean }> {
  const select = filters.payment_method ? `${SELECT}, pm:payments!inner(method)` : SELECT;
  const out: ReportOrder[] = [];

  if (onlyIds) {
    for (let i = 0; i < onlyIds.length; i += 100) {
      const { data, error } = await supabase
        .from("orders")
        .select(select)
        .in("id", onlyIds.slice(i, i + 100))
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      out.push(...((data ?? []) as unknown as ReportOrder[]));
    }
    out.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { orders: out, truncated: false };
  }

  for (let from = 0; from < MAX_REPORT_ORDERS; from += PAGE) {
    const base = supabase
      .from("orders")
      .select(select)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    const { data, error } = await applyOrderFilters(base, filters, "pm.method").range(
      from,
      from + PAGE - 1
    );
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as ReportOrder[];
    out.push(...rows);
    if (rows.length < PAGE) return { orders: out, truncated: false };
  }
  return { orders: out, truncated: true };
}

/* ── Labels ──────────────────────────────────────────────────────────── */

const METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  mobile_money: "MoMo",
  card: "Card",
  bank_transfer: "Bank transfer",
  store_credit: "Store credit",
  credit: "Credit",
  cheque: "Cheque",
  other: "Other",
};
export const methodLabel = (m: string) =>
  METHOD_LABELS[m] ?? m.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

const SOURCE_LABELS: Record<string, string> = {
  pos: "Till (POS)",
  online: "Online",
  phone: "Phone",
  manual: "Recorded later",
  import: "Imported",
};
export const sourceLabel = (s: string) =>
  SOURCE_LABELS[s] ?? s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

const STATUS_LABELS: Record<string, string> = {
  completed: "Completed",
  refunded: "Refunded",
  voided: "Cancelled",
  draft: "Draft",
  confirmed: "Confirmed",
};
export const statusLabel = (s: string) => STATUS_LABELS[s] ?? s;

export const receiptNo = (id: string) => `#${id.slice(0, 8).toUpperCase()}`;

export const personName = (p: { first_name: string; last_name: string } | null) =>
  p ? `${p.first_name} ${p.last_name}`.trim() : "";

/* ── The sums ────────────────────────────────────────────────────────── */

type Bucket = { count: number; amount: number };

export type OrderLine = {
  order: ReportOrder;
  /** Sale payments by method (completed, not cancelled). */
  paidBy: Map<string, number>;
  paid: number;
  refunded: number;
  owing: number;
  methods: string;
  itemCount: number;
  itemsText: string;
};

export type SalesReport = {
  orders: OrderLine[];
  /** Completed + refunded: the sales that happened. */
  sales: OrderLine[];
  totals: {
    salesCount: number;
    grossSales: number;
    subtotal: number;
    discounts: number;
    tax: number;
    refunds: number;
    netSales: number;
    collected: number;
    owing: number;
    itemsSold: number;
    averageSale: number;
    cancelledCount: number;
    cancelledValue: number;
    customers: number;
    discountedSales: number;
  };
  byMethod: { method: string; count: number; amount: number; refunded: number; share: number }[];
  bySource: { source: string; count: number; amount: number; share: number }[];
  byCashier: { name: string; count: number; amount: number; average: number }[];
  byDay: { day: string; count: number; amount: number; discounts: number; refunds: number }[];
  byBranch: { name: string; count: number; amount: number }[];
  products: {
    name: string;
    unit: string;
    quantity: number;
    orders: number;
    revenue: number;
    discount: number;
    averagePrice: number;
    share: number;
  }[];
  topCustomers: { name: string; phone: string; count: number; amount: number }[];
};

function add(map: Map<string, Bucket>, key: string, amount: number, count = 1) {
  const b = map.get(key) ?? { count: 0, amount: 0 };
  b.count += count;
  b.amount += amount;
  map.set(key, b);
}

const isCancelledPayment = (p: ReportPayment) =>
  Boolean((p.provider_data as { voided_at?: string } | null)?.voided_at);

export function buildSalesReport(orders: ReportOrder[]): SalesReport {
  const lines: OrderLine[] = orders.map((order) => {
    const paidBy = new Map<string, number>();
    let refunded = 0;
    for (const p of order.payments ?? []) {
      const amt = Number(p.amount);
      if (amt < 0 || p.status === "refunded") refunded += Math.abs(amt);
      else if (p.status === "completed" && !isCancelledPayment(p)) {
        paidBy.set(p.method, (paidBy.get(p.method) ?? 0) + amt);
      }
    }
    const paid = [...paidBy.values()].reduce((s, v) => s + v, 0);
    const items = order.order_items ?? [];
    return {
      order,
      paidBy,
      paid,
      refunded,
      owing: order.status === "completed" ? Number(order.balance_due ?? 0) : 0,
      methods: [...paidBy.keys()].map(methodLabel).join(" + "),
      itemCount: items.reduce((s, i) => s + Number(i.quantity), 0),
      itemsText: items
        .map((i) => `${Number(i.quantity)}${i.unit_name ? ` ${i.unit_name}` : ""} × ${i.product_name}`)
        .join(", "),
    };
  });

  const sales = lines.filter((l) => l.order.status === "completed" || l.order.status === "refunded");
  const cancelled = lines.filter((l) => l.order.status === "voided");

  const sum = (xs: OrderLine[], f: (l: OrderLine) => number) => xs.reduce((s, l) => s + f(l), 0);
  const grossSales = sum(sales, (l) => Number(l.order.total_amount));
  const refunds = sum(sales, (l) => l.refunded);

  // Payment methods: money in by method, and money back out by method.
  const methodIn = new Map<string, Bucket>();
  const methodOut = new Map<string, number>();
  for (const l of sales) {
    for (const p of l.order.payments ?? []) {
      const amt = Number(p.amount);
      if (amt < 0 || p.status === "refunded") {
        methodOut.set(p.method, (methodOut.get(p.method) ?? 0) + Math.abs(amt));
      } else if (p.status === "completed" && !isCancelledPayment(p)) {
        add(methodIn, p.method, amt);
      }
    }
  }
  const collected = [...methodIn.values()].reduce((s, b) => s + b.amount, 0);
  const methodKeys = new Set([...methodIn.keys(), ...methodOut.keys()]);
  const byMethod = [...methodKeys]
    .map((m) => ({
      method: methodLabel(m),
      count: methodIn.get(m)?.count ?? 0,
      amount: methodIn.get(m)?.amount ?? 0,
      refunded: methodOut.get(m) ?? 0,
      share: collected ? (methodIn.get(m)?.amount ?? 0) / collected : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const source = new Map<string, Bucket>();
  const cashier = new Map<string, Bucket>();
  const branch = new Map<string, Bucket>();
  const day = new Map<string, { count: number; amount: number; discounts: number; refunds: number }>();
  const customer = new Map<string, { name: string; phone: string; count: number; amount: number }>();
  const product = new Map<
    string,
    { name: string; unit: string; quantity: number; orders: Set<string>; revenue: number; discount: number }
  >();

  for (const l of sales) {
    const o = l.order;
    const total = Number(o.total_amount);
    add(source, sourceLabel(o.source), total);
    add(cashier, personName(o.profiles) || "Unknown", total);
    add(branch, o.branches?.name ?? "No branch", total);
    const d = o.created_at.slice(0, 10);
    const dd = day.get(d) ?? { count: 0, amount: 0, discounts: 0, refunds: 0 };
    dd.count += 1;
    dd.amount += total;
    dd.discounts += Number(o.discount_amount);
    dd.refunds += l.refunded;
    day.set(d, dd);
    if (o.customers?.name) {
      const key = `${o.customers.name}|${o.customers.phone ?? ""}`;
      const c = customer.get(key) ?? { name: o.customers.name, phone: o.customers.phone ?? "", count: 0, amount: 0 };
      c.count += 1;
      c.amount += total;
      customer.set(key, c);
    }
    for (const i of o.order_items ?? []) {
      const key = `${i.product_name}|${i.unit_name ?? ""}`;
      const p = product.get(key) ?? {
        name: i.product_name,
        unit: i.unit_name ?? "",
        quantity: 0,
        orders: new Set<string>(),
        revenue: 0,
        discount: 0,
      };
      p.quantity += Number(i.quantity);
      p.orders.add(o.id);
      p.revenue += Number(i.total_amount);
      p.discount += Number(i.discount_amount);
      product.set(key, p);
    }
  }

  const productRevenue = [...product.values()].reduce((s, p) => s + p.revenue, 0);
  const share = (amount: number, of: number) => (of ? amount / of : 0);

  return {
    orders: lines,
    sales,
    totals: {
      salesCount: sales.length,
      grossSales,
      subtotal: sum(sales, (l) => Number(l.order.subtotal)),
      discounts: sum(sales, (l) => Number(l.order.discount_amount)),
      tax: sum(sales, (l) => Number(l.order.tax_amount)),
      refunds,
      netSales: grossSales - refunds,
      collected,
      owing: sum(sales, (l) => l.owing),
      itemsSold: sum(sales, (l) => l.itemCount),
      averageSale: sales.length ? grossSales / sales.length : 0,
      cancelledCount: cancelled.length,
      cancelledValue: sum(cancelled, (l) => Number(l.order.total_amount)),
      customers: customer.size,
      discountedSales: sales.filter((l) => Number(l.order.discount_amount) > 0).length,
    },
    byMethod,
    bySource: [...source.entries()]
      .map(([k, b]) => ({ source: k, count: b.count, amount: b.amount, share: share(b.amount, grossSales) }))
      .sort((a, b) => b.amount - a.amount),
    byCashier: [...cashier.entries()]
      .map(([k, b]) => ({ name: k, count: b.count, amount: b.amount, average: b.count ? b.amount / b.count : 0 }))
      .sort((a, b) => b.amount - a.amount),
    byDay: [...day.entries()]
      .map(([k, v]) => ({ day: k, ...v }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    byBranch: [...branch.entries()]
      .map(([k, b]) => ({ name: k, count: b.count, amount: b.amount }))
      .sort((a, b) => b.amount - a.amount),
    products: [...product.values()]
      .map((p) => ({
        name: p.name,
        unit: p.unit,
        quantity: p.quantity,
        orders: p.orders.size,
        revenue: p.revenue,
        discount: p.discount,
        averagePrice: p.quantity ? p.revenue / p.quantity : 0,
        share: share(p.revenue, productRevenue),
      }))
      .sort((a, b) => b.revenue - a.revenue),
    topCustomers: [...customer.values()].sort((a, b) => b.amount - a.amount).slice(0, 20),
  };
}
