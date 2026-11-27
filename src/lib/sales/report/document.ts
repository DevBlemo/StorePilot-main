import { plural, type ReportDocument, type ReportTable } from "@/lib/reports/export/types";
import {
  methodLabel,
  personName,
  receiptNo,
  sourceLabel,
  statusLabel,
  type SalesReport,
} from "./data";

/**
 * The sales report as a ReportDocument: summary tables for reading, then a
 * sheet per level of detail (every sale, every item line, every product,
 * every payment, each day).
 */
export function salesReportDocument(r: SalesReport, currency: string): ReportDocument {
  const t = r.totals;
  const voidedRows = r.orders.flatMap((l, i) => (l.order.status === "voided" ? [i] : []));
  const by = (m: string) => r.sales.reduce((s, l) => s + (l.paidBy.get(m) ?? 0), 0);

  const tables: ReportTable[] = [
    {
      title: "Payment methods",
      placement: "summary",
      half: true,
      columns: [
        { header: "Method" },
        { header: "Payments", kind: "count" },
        { header: "Collected", kind: "money" },
        { header: "Share", kind: "pct" },
        { header: "Refunded", kind: "money" },
      ],
      rows: r.byMethod.map((m) => [m.method, m.count, m.amount, m.share, m.refunded]),
      total: ["Total", r.byMethod.reduce((s, m) => s + m.count, 0), t.collected, 1, t.refunds],
    },
    {
      title: "Sales channels",
      placement: "summary",
      half: true,
      columns: [{ header: "Channel" }, { header: "Sales", kind: "count" }, { header: "Amount", kind: "money" }, { header: "Share", kind: "pct" }],
      rows: r.bySource.map((s) => [s.source, s.count, s.amount, s.share]),
    },
    {
      title: "Cashiers",
      placement: "summary",
      half: r.byBranch.length > 1,
      columns: [{ header: "Cashier" }, { header: "Sales", kind: "count" }, { header: "Amount", kind: "money" }, { header: "Average sale", kind: "money" }],
      rows: r.byCashier.map((c) => [c.name, c.count, c.amount, c.average]),
    },
    ...(r.byBranch.length > 1
      ? [
          {
            title: "Branches",
            placement: "summary" as const,
            half: true,
            columns: [{ header: "Branch" }, { header: "Sales", kind: "count" as const }, { header: "Amount", kind: "money" as const }],
            rows: r.byBranch.map((b) => [b.name, b.count, b.amount]),
          },
        ]
      : []),
    {
      title: "Top products",
      placement: "summary",
      columns: [
        { header: "Product", width: 36 },
        { header: "Unit" },
        { header: "Quantity", kind: "qty" },
        { header: "Sales", kind: "count" },
        { header: "Revenue", kind: "money" },
        { header: "Share", kind: "pct" },
      ],
      rows: r.products.slice(0, 15).map((p) => [p.name, p.unit, p.quantity, p.orders, p.revenue, p.share]),
    },
    ...(r.topCustomers.length
      ? [
          {
            title: "Top customers",
            placement: "summary" as const,
            columns: [
              { header: "Customer" },
              { header: "Phone", kind: "phone" as const },
              { header: "Sales", kind: "count" as const },
              { header: "Amount", kind: "money" as const },
            ],
            rows: r.topCustomers.slice(0, 10).map((c) => [c.name, c.phone, c.count, c.amount]),
          },
        ]
      : []),
    {
      title: "Daily totals",
      placement: "summary",
      columns: [
        { header: "Day", kind: "date" },
        { header: "Sales", kind: "count" },
        { header: "Amount", kind: "money" },
        { header: "Discounts", kind: "money" },
        { header: "Refunds", kind: "money" },
        { header: "Net", kind: "money" },
        { header: "Average sale", kind: "money" },
      ],
      rows: r.byDay.map((d) => [d.day, d.count, d.amount, d.discounts, d.refunds, d.amount - d.refunds, d.count ? d.amount / d.count : 0]),
      total: ["Total", t.salesCount, t.grossSales, t.discounts, t.refunds, t.netSales, t.averageSale],
    },

    {
      title: "All sales",
      sheet: "Sales",
      placement: "detail",
      mutedRows: voidedRows,
      columns: [
        { header: "Date", kind: "datetime", pdfWidth: 66 },
        { header: "Receipt", width: 12, pdfWidth: 54 },
        { header: "Status", width: 11 },
        { header: "Channel", width: 14 },
        { header: "Branch", width: 16 },
        { header: "Cashier", width: 18 },
        { header: "Customer", width: 20 },
        { header: "Phone", kind: "phone" },
        { header: "Items", kind: "qty", width: 8 },
        { header: "Products", width: 50, pdfWidth: 150 },
        { header: "Subtotal", kind: "money" },
        { header: "Discount", kind: "money" },
        { header: "Tax", kind: "money" },
        { header: "Total", kind: "money" },
        { header: "Cash", kind: "money" },
        { header: "MoMo", kind: "money" },
        { header: "Card", kind: "money" },
        { header: "Other", kind: "money" },
        { header: "Paid by", width: 18 },
        { header: "Refunded", kind: "money" },
        { header: "Still owing", kind: "money" },
        { header: "Notes", width: 40 },
      ],
      rows: r.orders.map((l) => {
        const o = l.order;
        const other = [...l.paidBy.entries()]
          .filter(([m]) => !["cash", "mobile_money", "card"].includes(m))
          .reduce((s, [, v]) => s + v, 0);
        return [
          o.created_at, receiptNo(o.id), statusLabel(o.status), sourceLabel(o.source), o.branches?.name ?? "",
          personName(o.profiles), o.customers?.name ?? "Walk-in", o.customers?.phone ?? "", l.itemCount, l.itemsText,
          Number(o.subtotal), Number(o.discount_amount), Number(o.tax_amount), Number(o.total_amount),
          l.paidBy.get("cash") ?? 0, l.paidBy.get("mobile_money") ?? 0, l.paidBy.get("card") ?? 0, other,
          l.methods, l.refunded, l.owing, o.notes ?? "",
        ];
      }),
      total: [
        "Total (sales only)", null, null, null, null, null, null, null, t.itemsSold, null,
        t.subtotal, t.discounts, t.tax, t.grossSales,
        by("cash"), by("mobile_money"), by("card"), t.collected - by("cash") - by("mobile_money") - by("card"),
        null, t.refunds, t.owing, null,
      ],
      // Too wide for a page; the PDF prints the compact list below instead.
      excelOnly: true,
    },
    {
      title: "All sales",
      placement: "detail",
      mutedRows: voidedRows,
      columns: [
        { header: "Date", kind: "datetime", pdfWidth: 70 },
        { header: "Receipt", pdfWidth: 56 },
        { header: "Customer" },
        { header: "Items", pdfWidth: 190 },
        { header: "Channel" },
        { header: "Cashier" },
        { header: "Paid by" },
        { header: "Discount", kind: "money" },
        { header: "Refunded", kind: "money" },
        { header: "Owing", kind: "money" },
        { header: "Total", kind: "money" },
        { header: "Status" },
      ],
      rows: r.orders.map((l) => {
        const o = l.order;
        return [
          o.created_at, receiptNo(o.id), o.customers?.name ?? "Walk-in", l.itemsText, sourceLabel(o.source),
          personName(o.profiles), l.methods, Number(o.discount_amount), l.refunded, l.owing,
          Number(o.total_amount), statusLabel(o.status),
        ];
      }),
      total: ["Total (sales only)", null, null, `${t.itemsSold} items`, null, null, null, t.discounts, t.refunds, t.owing, t.grossSales, null],
      pdfOnly: true,
    },
    {
      title: "Items sold",
      placement: "detail",
      excelOnly: true,
      columns: [
        { header: "Date", kind: "datetime" },
        { header: "Receipt", width: 12 },
        { header: "Product", width: 34 },
        { header: "Quantity", kind: "qty" },
        { header: "Unit", width: 10 },
        { header: "Unit price", kind: "money" },
        { header: "Discount", kind: "money" },
        { header: "Tax", kind: "money" },
        { header: "Line total", kind: "money" },
        { header: "Customer", width: 20 },
        { header: "Cashier", width: 18 },
        { header: "Channel", width: 14 },
        { header: "Paid by", width: 18 },
        { header: "Status", width: 11 },
      ],
      rows: r.orders.flatMap((l) =>
        (l.order.order_items ?? []).map((i) => [
          l.order.created_at, receiptNo(l.order.id), i.product_name, Number(i.quantity), i.unit_name ?? "",
          Number(i.unit_price), Number(i.discount_amount), Number(i.tax_amount), Number(i.total_amount),
          l.order.customers?.name ?? "Walk-in", personName(l.order.profiles), sourceLabel(l.order.source),
          l.methods, statusLabel(l.order.status),
        ])
      ),
    },
    {
      title: "Products",
      placement: "detail",
      excelOnly: true,
      columns: [
        { header: "Product", width: 36 },
        { header: "Unit", width: 10 },
        { header: "Quantity sold", kind: "qty" },
        { header: "Sales it was in", kind: "count", width: 15 },
        { header: "Revenue", kind: "money" },
        { header: "Discount given", kind: "money", width: 15 },
        { header: "Average price", kind: "money" },
        { header: "Share of revenue", kind: "pct", width: 16 },
      ],
      rows: r.products.map((p) => [p.name, p.unit, p.quantity, p.orders, p.revenue, p.discount, p.averagePrice, p.share]),
      total: [
        "Total", null, r.products.reduce((s, p) => s + p.quantity, 0), null,
        r.products.reduce((s, p) => s + p.revenue, 0), r.products.reduce((s, p) => s + p.discount, 0), null, 1,
      ],
    },
    {
      title: "Payments",
      placement: "detail",
      excelOnly: true,
      columns: [
        { header: "Paid on", kind: "datetime" },
        { header: "Receipt", width: 12 },
        { header: "Method", width: 14 },
        { header: "Amount", kind: "money" },
        { header: "Type", width: 18 },
        { header: "Reason", width: 30 },
        { header: "Customer", width: 20 },
        { header: "Cashier", width: 18 },
        { header: "Sale status", width: 12 },
      ],
      rows: r.orders.flatMap((l) =>
        (l.order.payments ?? []).map((p) => {
          const pd = (p.provider_data ?? {}) as { kind?: string; reason?: string; void_reason?: string; voided_at?: string };
          const amt = Number(p.amount);
          const type =
            amt < 0 || p.status === "refunded"
              ? "Refund"
              : pd.voided_at
                ? "Cancelled with sale"
                : pd.kind === "balance"
                  ? "Balance payment"
                  : p.status === "completed"
                    ? "Sale payment"
                    : p.status;
          return [
            p.created_at, receiptNo(l.order.id), methodLabel(p.method), amt, type, pd.reason || pd.void_reason || "",
            l.order.customers?.name ?? "Walk-in", personName(l.order.profiles), statusLabel(l.order.status),
          ];
        })
      ),
    },
  ];

  return {
    title: "Sales report",
    fileStem: "sales-report",
    kpis: [
      { label: "Gross sales", value: t.grossSales, kind: "money" },
      { label: "Refunds", value: t.refunds, kind: "money" },
      { label: "Net sales", value: t.netSales, kind: "money" },
      { label: "Money collected", value: t.collected, kind: "money" },
      { label: "Number of sales", value: t.salesCount, kind: "count" },
      { label: "Average sale", value: t.averageSale, kind: "money" },
      { label: "Discounts given", value: t.discounts, kind: "money" },
      { label: "Still owed", value: t.owing, kind: "money" },
    ],
    notes: [
      `${plural(t.itemsSold, "item")} sold · ${plural(t.discountedSales, "sale")} with a discount · ${currency} ${t.tax.toFixed(2)} tax · ${plural(t.customers, "named customer")}` +
        (t.cancelledCount ? ` · ${plural(t.cancelledCount, "cancelled sale")} (${currency} ${t.cancelledValue.toFixed(2)}) not counted` : ""),
    ],
    tables,
  };
}
