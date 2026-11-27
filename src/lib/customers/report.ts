import type { SupabaseClient } from "@supabase/supabase-js";
import type { CustomerWithSegment } from "@/hooks/use-customers";
import { methodLabel, receiptNo, statusLabel } from "@/lib/sales/report/data";
import { plural, type ReportDocument, type ReportTable } from "@/lib/reports/export/types";

/**
 * The customers report: who they are, what they bought over the chosen
 * period, how they pay, and what they still owe.
 * ─────────────────────────────────────────────────────────────────────────────
 * Spending counts completed and refunded sales, less what was refunded, so a
 * returned purchase doesn't make a customer look more valuable than they are.
 */

const PAGE = 1000;
export const MAX_REPORT_CUSTOMER_ORDERS = 30_000;

type Payment = { method: string; amount: number; status: string; provider_data: Record<string, unknown> | null };
export type CustomerOrder = {
  id: string;
  customer_id: string;
  created_at: string;
  status: string;
  source: string;
  total_amount: number;
  discount_amount: number;
  balance_due?: number | null;
  order_items: { product_name: string; quantity: number; unit_name: string | null; total_amount: number }[];
  payments: Payment[];
  branches: { name: string } | null;
};

export async function fetchCustomerOrders(
  supabase: SupabaseClient,
  opts: { branchId: string | null; from?: string; to?: string }
): Promise<{ orders: CustomerOrder[]; truncated: boolean }> {
  const out: CustomerOrder[] = [];
  for (let start = 0; start < MAX_REPORT_CUSTOMER_ORDERS; start += PAGE) {
    let q = supabase
      .from("orders")
      .select(
        "*, order_items(product_name, quantity, unit_name, total_amount), payments(method, amount, status, provider_data), branches(name)"
      )
      .not("customer_id", "is", null)
      .in("status", ["completed", "refunded"])
      .order("created_at", { ascending: false })
      .order("id")
      .range(start, start + PAGE - 1);
    if (opts.branchId) q = q.eq("branch_id", opts.branchId);
    if (opts.from) q = q.gte("created_at", opts.from);
    if (opts.to) q = q.lte("created_at", `${opts.to}T23:59:59`);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as CustomerOrder[];
    out.push(...rows);
    if (rows.length < PAGE) return { orders: out, truncated: false };
  }
  return { orders: out, truncated: true };
}

const SEGMENT: Record<string, string> = {
  new: "New",
  regular: "Regular",
  vip: "VIP",
  whale: "Whale",
  at_risk: "At risk",
};

function refundedOf(o: CustomerOrder) {
  return (o.payments ?? []).reduce(
    (s, p) => (Number(p.amount) < 0 || p.status === "refunded" ? s + Math.abs(Number(p.amount)) : s),
    0
  );
}

export function customersReportDocument(
  customers: CustomerWithSegment[],
  orders: CustomerOrder[],
  opts: { periodLabel: string; from?: string }
): ReportDocument {
  const ids = new Set(customers.map((c) => c.id));
  const mine = orders.filter((o) => ids.has(o.customer_id));

  type Stats = {
    orders: number;
    spent: number;
    refunded: number;
    items: number;
    first: string;
    last: string;
    products: Map<string, number>;
    methods: Map<string, number>;
    owing: number;
  };
  const stats = new Map<string, Stats>();
  for (const o of mine) {
    const s =
      stats.get(o.customer_id) ??
      { orders: 0, spent: 0, refunded: 0, items: 0, first: o.created_at, last: o.created_at, products: new Map(), methods: new Map(), owing: 0 };
    const refunded = refundedOf(o);
    s.orders += 1;
    s.spent += Number(o.total_amount) - refunded;
    s.refunded += refunded;
    for (const i of o.order_items ?? []) {
      s.items += Number(i.quantity);
      s.products.set(i.product_name, (s.products.get(i.product_name) ?? 0) + Number(i.quantity));
    }
    for (const p of o.payments ?? []) {
      const voided = Boolean((p.provider_data as { voided_at?: string } | null)?.voided_at);
      if (p.status === "completed" && Number(p.amount) > 0 && !voided) {
        s.methods.set(p.method, (s.methods.get(p.method) ?? 0) + Number(p.amount));
      }
    }
    if (o.status === "completed") s.owing += Number(o.balance_due ?? 0);
    if (o.created_at < s.first) s.first = o.created_at;
    if (o.created_at > s.last) s.last = o.created_at;
    stats.set(o.customer_id, s);
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";

  const rows = customers.map((c) => {
    const s = stats.get(c.id);
    return {
      c,
      s,
      orders: s?.orders ?? 0,
      spent: s?.spent ?? 0,
      avg: s?.orders ? s.spent / s.orders : 0,
      favourite: s ? top(s.products) : "",
      method: s ? methodLabel(top(s.methods) || "") : "",
      debt: Number(c.outstanding_balance ?? 0),
    };
  });
  rows.sort((a, b) => b.spent - a.spent || a.c.name.localeCompare(b.c.name));

  const active = rows.filter((r) => r.orders > 0);
  const revenue = active.reduce((s, r) => s + r.spent, 0);
  const orderCount = active.reduce((s, r) => s + r.orders, 0);
  const debtors = rows.filter((r) => r.debt > 0);
  const debt = debtors.reduce((s, r) => s + r.debt, 0);
  const newInPeriod = opts.from ? rows.filter((r) => r.c.created_at.slice(0, 10) >= opts.from!).length : null;
  const notSeen = rows.filter((r) => {
    if (!r.c.last_purchase_at) return false;
    return Date.now() - new Date(r.c.last_purchase_at).getTime() >= 60 * 86_400_000;
  });

  const segments = new Map<string, { n: number; spent: number; debt: number }>();
  for (const r of rows) {
    const k = SEGMENT[r.c.segment] ?? r.c.segment;
    const g = segments.get(k) ?? { n: 0, spent: 0, debt: 0 };
    g.n += 1;
    g.spent += r.spent;
    g.debt += r.debt;
    segments.set(k, g);
  }

  const contact = (r: (typeof rows)[number]) => r.c.phone ?? r.c.email ?? "";
  const byId = new Map(customers.map((c) => [c.id, c]));

  const tables: ReportTable[] = [
    {
      title: "By customer group",
      placement: "summary",
      half: true,
      columns: [
        { header: "Group" },
        { header: "Customers", kind: "count" },
        { header: "Spent in period", kind: "money" },
        { header: "Owing", kind: "money" },
      ],
      rows: [...segments.entries()].sort((a, b) => b[1].spent - a[1].spent).map(([k, g]) => [k, g.n, g.spent, g.debt]),
      total: ["Total", rows.length, revenue, debt],
    },
    {
      title: "Customers who owe",
      placement: "summary",
      half: true,
      columns: [
        { header: "Customer" },
        { header: "Phone", kind: "phone" },
        { header: "Owing", kind: "money" },
        { header: "Credit limit", kind: "money" },
      ],
      rows: debtors.sort((a, b) => b.debt - a.debt).slice(0, 25).map((r) => [r.c.name, r.c.phone ?? "", r.debt, Number(r.c.credit_limit ?? 0) || null]),
      total: debtors.length > 1 ? ["Total", null, debt, null] : undefined,
      empty: "No customer owes anything.",
    },
    {
      title: `Top customers (${opts.periodLabel})`,
      placement: "summary",
      columns: [
        { header: "Customer", width: 24 },
        { header: "Phone", kind: "phone" },
        { header: "Purchases", kind: "count" },
        { header: "Spent", kind: "money" },
        { header: "Average purchase", kind: "money" },
        { header: "Last purchase", kind: "date" },
        { header: "Favourite product", width: 28 },
      ],
      rows: active.slice(0, 20).map((r) => [
        r.c.name, contact(r), r.orders, r.spent, r.avg, r.s?.last.slice(0, 10) ?? "", r.favourite,
      ]),
      empty: "No named customers bought anything in this period.",
    },
    {
      title: "Not seen for 60 days or more",
      placement: "summary",
      columns: [
        { header: "Customer", width: 24 },
        { header: "Phone", kind: "phone" },
        { header: "Last purchase", kind: "date" },
        { header: "Owing", kind: "money" },
      ],
      rows: notSeen
        .sort((a, b) => (a.c.last_purchase_at ?? "").localeCompare(b.c.last_purchase_at ?? ""))
        .slice(0, 25)
        .map((r) => [r.c.name, contact(r), r.c.last_purchase_at?.slice(0, 10) ?? "", r.debt || null]),
      empty: "Every customer has bought something in the last 60 days.",
    },
    {
      title: "All customers",
      sheet: "Customers",
      placement: "detail",
      columns: [
        { header: "Customer", width: 24, pdfWidth: 110 },
        { header: "Phone", kind: "phone" },
        { header: "Email", width: 24 },
        { header: "Business", width: 20 },
        { header: "Address", width: 26 },
        { header: "Group", width: 10 },
        { header: "Customer since", kind: "date" },
        { header: "Last purchase", kind: "date" },
        { header: "Purchases", kind: "count" },
        { header: "Items bought", kind: "qty" },
        { header: "Spent", kind: "money" },
        { header: "Refunded", kind: "money" },
        { header: "Average purchase", kind: "money" },
        { header: "Favourite product", width: 26 },
        { header: "Usually pays by", width: 14 },
        { header: "Owing", kind: "money" },
        { header: "Credit limit", kind: "money" },
        { header: "Tags", width: 18 },
        { header: "Notes", width: 30 },
      ],
      rows: rows.map((r) => [
        r.c.name, r.c.phone ?? "", r.c.email ?? "", r.c.business_name ?? "", r.c.address ?? "",
        SEGMENT[r.c.segment] ?? r.c.segment, r.c.created_at.slice(0, 10), r.c.last_purchase_at?.slice(0, 10) ?? "",
        r.orders, r.s?.items ?? 0, r.spent, r.s?.refunded ?? 0, r.avg, r.favourite, r.method,
        r.debt, Number(r.c.credit_limit ?? 0) || null, (r.c.tags ?? []).join(", "), r.c.notes ?? "",
      ]),
      total: ["Total", null, null, null, null, null, null, null, orderCount, active.reduce((s, r) => s + (r.s?.items ?? 0), 0), revenue, null, null, null, null, debt, null, null, null],
      excelOnly: true,
    },
    {
      title: "All customers",
      placement: "detail",
      pdfOnly: true,
      columns: [
        { header: "Customer", pdfWidth: 120 },
        { header: "Phone / email", pdfWidth: 110 },
        { header: "Group" },
        { header: "Last purchase", kind: "date" },
        { header: "Purchases", kind: "count" },
        { header: "Spent", kind: "money" },
        { header: "Average", kind: "money" },
        { header: "Favourite product", pdfWidth: 130 },
        { header: "Pays by" },
        { header: "Owing", kind: "money" },
      ],
      rows: rows.map((r) => [
        r.c.name, contact(r), SEGMENT[r.c.segment] ?? r.c.segment, r.c.last_purchase_at?.slice(0, 10) ?? "",
        r.orders, r.spent, r.avg, r.favourite, r.method, r.debt,
      ]),
      total: ["Total", null, null, null, orderCount, revenue, null, null, null, debt],
    },
    {
      title: "Purchase history",
      placement: "detail",
      excelOnly: true,
      columns: [
        { header: "Date", kind: "datetime" },
        { header: "Receipt", width: 12 },
        { header: "Customer", width: 24 },
        { header: "Phone", kind: "phone" },
        { header: "Products", width: 50 },
        { header: "Items", kind: "qty" },
        { header: "Discount", kind: "money" },
        { header: "Total", kind: "money" },
        { header: "Refunded", kind: "money" },
        { header: "Owing", kind: "money" },
        { header: "Paid by", width: 18 },
        { header: "Branch", width: 16 },
        { header: "Status", width: 11 },
      ],
      rows: mine.map((o) => {
        const c = byId.get(o.customer_id);
        const methods = [
          ...new Set(
            (o.payments ?? [])
              .filter((p) => p.status === "completed" && Number(p.amount) > 0)
              .map((p) => methodLabel(p.method))
          ),
        ].join(" + ");
        return [
          o.created_at,
          receiptNo(o.id),
          c?.name ?? "",
          c?.phone ?? "",
          (o.order_items ?? []).map((i) => `${Number(i.quantity)}${i.unit_name ? ` ${i.unit_name}` : ""} × ${i.product_name}`).join(", "),
          (o.order_items ?? []).reduce((s, i) => s + Number(i.quantity), 0),
          Number(o.discount_amount),
          Number(o.total_amount),
          refundedOf(o),
          o.status === "completed" ? Number(o.balance_due ?? 0) : 0,
          methods,
          o.branches?.name ?? "",
          statusLabel(o.status),
        ];
      }),
    },
  ];

  return {
    title: "Customers report",
    fileStem: "customers-report",
    kpis: [
      { label: "Customers", value: rows.length, kind: "count" },
      { label: "Bought in period", value: active.length, kind: "count" },
      { label: "Spent by customers", value: revenue, kind: "money" },
      { label: "Average per customer", value: active.length ? revenue / active.length : 0, kind: "money" },
      { label: "Purchases", value: orderCount, kind: "count" },
      { label: "Average purchase", value: orderCount ? revenue / orderCount : 0, kind: "money" },
      { label: "Owed by customers", value: debt, kind: "money" },
      newInPeriod !== null
        ? { label: "New customers", value: newInPeriod, kind: "count" }
        : { label: "Customers who owe", value: debtors.length, kind: "count" },
    ],
    notes: [
      `Purchases and spending cover ${opts.periodLabel.toLowerCase()} · Spending is after refunds · ${plural(notSeen.length, "customer")} not seen for 60 days or more`,
    ],
    tables,
  };
}
