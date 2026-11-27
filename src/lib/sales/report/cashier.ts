import type { SupabaseClient } from "@supabase/supabase-js";
import { plural, type ReportDocument, type ReportTable } from "@/lib/reports/export/types";
import { methodLabel, receiptNo, type SalesReport } from "./data";

/**
 * A cashier's own daily report, from the till.
 * ─────────────────────────────────────────────────────────────────────────────
 * Short and practical: what I sold, how I was paid, how much cash I should
 * be handing over, what I sold most of, and every sale. Only the cashier's
 * own sales (orders.cashier_id), plus balances they collected on older
 * part-paid sales, which went into their drawer even though the sale wasn't
 * theirs (the same rule the shift count uses).
 */

export type BalanceCollected = {
  method: string;
  amount: number;
  created_at: string;
  orders: { id: string; customers: { name: string } | null } | null;
};

export type ShiftRow = {
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  closing_cash: number | null;
  expected_cash: number | null;
  variance: number | null;
};

export async function fetchCashierExtras(
  supabase: SupabaseClient,
  cashierId: string,
  from: string,
  to: string
): Promise<{ balances: BalanceCollected[]; shifts: ShiftRow[] }> {
  const end = `${to}T23:59:59`;
  const [b, s] = await Promise.all([
    supabase
      .from("payments")
      .select("method, amount, created_at, orders(id, customers(name))")
      .eq("status", "completed")
      .eq("provider_data->>kind", "balance")
      .eq("provider_data->>collected_by", cashierId)
      .gte("created_at", from)
      .lte("created_at", end)
      .order("created_at"),
    supabase
      .from("shifts")
      .select("opened_at, closed_at, opening_cash, closing_cash, expected_cash, variance")
      .eq("cashier_id", cashierId)
      .gte("opened_at", from)
      .lte("opened_at", end)
      .order("opened_at"),
  ]);
  return {
    // Either can be missing on an older database; the report goes on without.
    balances: b.error ? [] : ((b.data ?? []) as unknown as BalanceCollected[]),
    shifts: s.error ? [] : ((s.data ?? []) as ShiftRow[]),
  };
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function cashierReportDocument(
  r: SalesReport,
  extras: { balances: BalanceCollected[]; shifts: ShiftRow[]; cashierName: string; multiDay: boolean }
): ReportDocument {
  const t = r.totals;
  const method = (m: string) => r.byMethod.find((x) => x.method === methodLabel(m));
  const cashIn = method("cash")?.amount ?? 0;
  const cashOut = method("cash")?.refunded ?? 0;
  const momo = method("mobile_money")?.amount ?? 0;
  const otherIn = t.collected - cashIn - momo;
  const balanceCash = extras.balances.filter((b) => b.method === "cash").reduce((s, b) => s + Number(b.amount), 0);
  const balanceAll = extras.balances.reduce((s, b) => s + Number(b.amount), 0);
  const handOver = cashIn + balanceCash - cashOut;

  // Hour by hour, for a single day; day by day when the range is longer.
  const buckets = new Map<string, { count: number; amount: number }>();
  for (const l of r.sales) {
    const d = new Date(l.order.created_at);
    const key = extras.multiDay ? l.order.created_at.slice(0, 10) : String(d.getHours()).padStart(2, "0");
    const b = buckets.get(key) ?? { count: 0, amount: 0 };
    b.count += 1;
    b.amount += Number(l.order.total_amount);
    buckets.set(key, b);
  }

  const shiftRows = extras.shifts;
  const opening = shiftRows.reduce((s, x) => s + Number(x.opening_cash ?? 0), 0);

  const cashLines: [string, number | null][] = [
    ...(shiftRows.length ? ([["Opening float", opening]] as [string, number][]) : []),
    ["Cash from my sales", cashIn],
    ...(balanceCash ? ([["Cash from balances collected", balanceCash]] as [string, number][]) : []),
    ...(cashOut ? ([["Less cash refunded", -cashOut]] as [string, number][]) : []),
    ["Cash to hand over (sales)", handOver],
    ...(shiftRows.length ? ([["Expected in the drawer", opening + handOver]] as [string, number][]) : []),
  ];

  const issues = r.orders.filter((l) => l.refunded > 0 || l.order.status === "voided" || l.owing > 0);

  const tables: ReportTable[] = [
    {
      title: "How I was paid",
      placement: "summary",
      half: true,
      columns: [{ header: "Method" }, { header: "Payments", kind: "count" }, { header: "Amount", kind: "money" }, { header: "Refunded", kind: "money" }],
      rows: r.byMethod.map((m) => [m.method, m.count, m.amount, m.refunded]),
      total: ["Total", r.byMethod.reduce((s, m) => s + m.count, 0), t.collected, t.refunds],
      empty: "No payments.",
    },
    {
      title: "Cash",
      placement: "summary",
      half: true,
      columns: [{ header: "Line", width: 30 }, { header: "Amount", kind: "money" }],
      rows: cashLines,
    },
    ...(shiftRows.length
      ? [
          {
            title: "Shifts",
            placement: "summary" as const,
            columns: [
              { header: "Opened" },
              { header: "Closed" },
              { header: "Opening float", kind: "money" as const },
              { header: "Expected", kind: "money" as const },
              { header: "Counted", kind: "money" as const },
              { header: "Over or short", kind: "money" as const },
            ],
            rows: shiftRows.map((x) => [
              extras.multiDay ? new Date(x.opened_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : time(x.opened_at),
              x.closed_at ? time(x.closed_at) : "Still open",
              Number(x.opening_cash ?? 0),
              x.expected_cash,
              x.closing_cash,
              x.variance,
            ]),
          },
        ]
      : []),
    {
      title: "What I sold",
      placement: "summary",
      columns: [
        { header: "Product", width: 34 },
        { header: "Unit" },
        { header: "Quantity", kind: "qty" },
        { header: "Amount", kind: "money" },
      ],
      rows: r.products.map((p) => [p.name, p.unit, p.quantity, p.revenue]),
      total: ["Total", null, r.products.reduce((s, p) => s + p.quantity, 0), r.products.reduce((s, p) => s + p.revenue, 0)],
      empty: "Nothing sold.",
    },
    {
      title: extras.multiDay ? "By day" : "By hour",
      placement: "summary",
      half: issues.length > 0,
      columns: [
        { header: extras.multiDay ? "Day" : "Hour", kind: extras.multiDay ? "date" : "text" },
        { header: "Sales", kind: "count" },
        { header: "Amount", kind: "money" },
      ],
      rows: [...buckets.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([k, b]) => [extras.multiDay ? k : `${k}:00 to ${String((Number(k) + 1) % 24).padStart(2, "0")}:00`, b.count, b.amount]),
    },
    ...(issues.length
      ? [
          {
            title: "Refunds, cancellations and balances owing",
            placement: "summary" as const,
            half: true,
            columns: [
              { header: "Receipt" },
              { header: "What happened" },
              { header: "Amount", kind: "money" as const },
            ],
            rows: issues.map((l) => [
              receiptNo(l.order.id),
              l.order.status === "voided"
                ? `Cancelled${l.order.notes ? `: ${l.order.notes.replace(/^Cancelled:\s*/i, "")}` : ""}`
                : l.refunded > 0
                  ? "Refunded"
                  : `Owes, customer ${l.order.customers?.name ?? ""}`.trim(),
              l.order.status === "voided" ? Number(l.order.total_amount) : l.refunded > 0 ? l.refunded : l.owing,
            ]),
          },
        ]
      : []),
    ...(extras.balances.length
      ? [
          {
            title: "Balances I collected",
            placement: "summary" as const,
            columns: [
              { header: "Time" },
              { header: "Receipt" },
              { header: "Customer" },
              { header: "Paid by" },
              { header: "Amount", kind: "money" as const },
            ],
            rows: extras.balances.map((b) => [
              extras.multiDay ? new Date(b.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : time(b.created_at),
              b.orders ? receiptNo(b.orders.id) : "",
              b.orders?.customers?.name ?? "",
              methodLabel(b.method),
              Number(b.amount),
            ]),
            total: ["Total", null, null, null, balanceAll],
          },
        ]
      : []),
    {
      title: "My sales",
      sheet: "Sales",
      placement: "detail",
      mutedRows: r.orders.flatMap((l, i) => (l.order.status === "voided" ? [i] : [])),
      columns: [
        { header: extras.multiDay ? "Date" : "Time", kind: extras.multiDay ? "datetime" : "text", pdfWidth: extras.multiDay ? 70 : 40 },
        { header: "Receipt", width: 12, pdfWidth: 56 },
        { header: "Customer", width: 18 },
        { header: "Items", width: 46, pdfWidth: 230 },
        { header: "Paid by", width: 16 },
        { header: "Discount", kind: "money" },
        { header: "Total", kind: "money" },
        { header: "Owing", kind: "money" },
        { header: "Status", width: 11 },
      ],
      rows: r.orders.map((l) => [
        extras.multiDay ? l.order.created_at : time(l.order.created_at),
        receiptNo(l.order.id),
        l.order.customers?.name ?? "Walk-in",
        l.itemsText,
        l.methods,
        Number(l.order.discount_amount),
        Number(l.order.total_amount),
        l.owing,
        l.order.status === "voided" ? "Cancelled" : l.order.status === "refunded" ? "Refunded" : "Completed",
      ]),
      total: ["Total (sales only)", null, null, plural(t.itemsSold, "item"), null, t.discounts, t.grossSales, t.owing, null],
    },
  ];

  return {
    title: "Cashier daily report",
    fileStem: "cashier-report",
    kpis: [
      { label: "Total sales", value: t.grossSales, kind: "money" },
      { label: "Number of sales", value: t.salesCount, kind: "count" },
      { label: "Average sale", value: t.averageSale, kind: "money" },
      { label: "Items sold", value: t.itemsSold, kind: "qty" },
      { label: "Cash", value: cashIn, kind: "money" },
      { label: "MoMo", value: momo, kind: "money" },
      { label: "Card and other", value: otherIn, kind: "money" },
      { label: "Cash to hand over", value: handOver, kind: "money" },
    ],
    notes: [
      [
        `Cashier: ${extras.cashierName}`,
        t.discounts ? `Discounts given: ${t.discounts.toFixed(2)}` : null,
        t.refunds ? `Refunded: ${t.refunds.toFixed(2)}` : null,
        t.cancelledCount ? `${plural(t.cancelledCount, "cancelled sale")} not counted` : null,
        t.owing ? `Still owed on my sales: ${t.owing.toFixed(2)}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    ],
    tables,
  };
}
