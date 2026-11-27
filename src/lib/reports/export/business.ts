import type { SupabaseClient } from "@supabase/supabase-js";
import {
  periodBounds,
  toProfitAndLoss,
  type FinancialSummary,
  type ProductProfitRow,
} from "@/hooks/use-financials";
import type { SalesReport } from "@/lib/sales/report/data";
import { salesReportDocument } from "@/lib/sales/report/document";
import type { ReportDocument, ReportTable } from "./types";

/**
 * The Reports page export: how the business did over the period.
 * ─────────────────────────────────────────────────────────────────────────────
 * The sales report, with profit on top: the same profit and loss the Profit
 * page shows (report_financial_summary, costs as recorded at the moment of
 * sale), product profitability, and the busiest hours. When the profit
 * reports aren't installed on the database yet, the sales part still exports
 * and says so.
 */

export async function fetchProfit(
  supabase: SupabaseClient,
  branchId: string | null,
  from: string,
  to: string
): Promise<{ summary: FinancialSummary | null; products: ProductProfitRow[] | null }> {
  const b = periodBounds(from, to);
  const args = { p_branch_id: branchId, p_from: b.from, p_to: b.to };
  const [s, p] = await Promise.all([
    supabase.rpc("report_financial_summary", args),
    supabase.rpc("report_product_profitability", args),
  ]);
  const summary = s.error ? null : ((Array.isArray(s.data) ? s.data[0] : s.data) as FinancialSummary | null);
  return { summary, products: p.error ? null : ((p.data ?? []) as ProductProfitRow[]) };
}

const n = (v: unknown) => Number(v ?? 0) || 0;

export function businessReportDocument(
  sales: SalesReport,
  profit: { summary: FinancialSummary | null; products: ProductProfitRow[] | null },
  currency: string
): ReportDocument {
  const base = salesReportDocument(sales, currency);
  const pnl = profit.summary ? toProfitAndLoss(profit.summary) : null;
  const t = sales.totals;

  const hours = new Map<number, { count: number; amount: number }>();
  for (const l of sales.sales) {
    const h = new Date(l.order.created_at).getHours();
    const v = hours.get(h) ?? { count: 0, amount: 0 };
    v.count += 1;
    v.amount += Number(l.order.total_amount);
    hours.set(h, v);
  }
  const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00 to ${String((h + 1) % 24).padStart(2, "0")}:00`;

  const profitTables: ReportTable[] = pnl
    ? [
        {
          title: "Profit and loss",
          placement: "summary",
          half: true,
          columns: [{ header: "Line", width: 30 }, { header: "Amount", kind: "money" }],
          rows: [
            ["Gross sales", pnl.grossSales],
            ["Less discounts", pnl.discounts ? -pnl.discounts : 0],
            ["Less refunds", pnl.refunds ? -pnl.refunds : 0],
            ["Net sales", pnl.netSales],
            ["Cost of goods sold", pnl.cogs ? -pnl.cogs : 0],
            ["Gross profit", pnl.grossProfit],
            ["Stock losses (damage, theft, shrinkage)", pnl.inventoryLosses ? -pnl.inventoryLosses : 0],
            ["Expenses", pnl.expenses ? -pnl.expenses : 0],
            ["Net profit", pnl.netProfit ?? pnl.netProfitOnCosted],
          ],
        },
        {
          title: "Expenses by category",
          placement: "summary",
          half: true,
          columns: [{ header: "Category", width: 26 }, { header: "Amount", kind: "money" }, { header: "Share", kind: "pct" }],
          rows: (profit.summary?.expenses_by_category ?? [])
            .sort((a, b) => n(b.amount) - n(a.amount))
            .map((e) => [e.category, n(e.amount), pnl.expenses ? n(e.amount) / pnl.expenses : 0]),
          total: ["Total", pnl.expenses, pnl.expenses ? 1 : 0],
          empty: "No approved expenses in this period.",
        },
      ]
    : [];

  const productRows = (profit.products ?? []).map((p) => {
    const gp = p.cogs === null ? null : n(p.net_sales) - n(p.cogs);
    return { p, gp, margin: gp !== null && n(p.net_sales) > 0 ? gp / n(p.net_sales) : null };
  });

  const productTables: ReportTable[] = profit.products
    ? [
        {
          title: "Most profitable products",
          placement: "summary",
          columns: [
            { header: "Product", width: 34 },
            { header: "Units sold", kind: "qty" },
            { header: "Net sales", kind: "money" },
            { header: "Cost", kind: "money" },
            { header: "Gross profit", kind: "money" },
            { header: "Margin", kind: "pct" },
          ],
          rows: productRows
            .filter((r) => r.gp !== null && n(r.p.units_sold) > 0)
            .sort((a, b) => (b.gp ?? 0) - (a.gp ?? 0))
            .slice(0, 15)
            .map((r) => [r.p.name, n(r.p.units_sold), n(r.p.net_sales), r.p.cogs, r.gp, r.margin]),
          empty: "No sales with a known cost in this period.",
        },
        {
          title: "Product profitability",
          placement: "detail",
          sheet: "Product profit",
          columns: [
            { header: "Product", width: 34, pdfWidth: 150 },
            { header: "Category", width: 18 },
            { header: "Units sold", kind: "qty" },
            { header: "Sales", kind: "count" },
            { header: "Gross sales", kind: "money" },
            { header: "Discounts", kind: "money" },
            { header: "Net sales", kind: "money" },
            { header: "Cost of goods", kind: "money" },
            { header: "Gross profit", kind: "money" },
            { header: "Margin", kind: "pct" },
            { header: "Cost basis", width: 11 },
            { header: "In stock", kind: "qty" },
            { header: "Last sold", kind: "date" },
          ],
          rows: productRows
            .filter((r) => n(r.p.units_sold) > 0)
            .sort((a, b) => n(b.p.net_sales) - n(a.p.net_sales))
            .map((r) => [
              r.p.name, r.p.category ?? "", n(r.p.units_sold), n(r.p.orders), n(r.p.gross_sales),
              n(r.p.discounts), n(r.p.net_sales), r.p.cogs, r.gp, r.margin,
              r.p.cost_status === "recorded" ? "Recorded" : r.p.cost_status === "estimated" ? "Estimated" : "Missing",
              n(r.p.stock), r.p.last_sold_at?.slice(0, 10) ?? "",
            ]),
        },
      ]
    : [];

  const busiest: ReportTable = {
    title: "Busiest hours",
    placement: "summary",
    half: true,
    columns: [{ header: "Hour" }, { header: "Sales", kind: "count" }, { header: "Amount", kind: "money" }],
    rows: [...hours.entries()].sort((a, b) => a[0] - b[0]).map(([h, v]) => [hourLabel(h), v.count, v.amount]),
  };

  // Sales tables after the profit ones; the busiest hours beside the channels.
  const salesSummary = base.tables.filter((x) => x.placement === "summary");
  const salesDetail = base.tables.filter((x) => x.placement === "detail");
  const channels = salesSummary.find((x) => x.title === "Sales channels");
  const ordered: ReportTable[] = [
    ...profitTables,
    ...salesSummary.flatMap((x) => (x === channels ? [x, { ...busiest }] : [x])),
    ...productTables.filter((x) => x.placement === "summary"),
    ...salesDetail,
    ...productTables.filter((x) => x.placement === "detail"),
  ];
  // Pair the busiest hours with channels; the cashier table that followed
  // channels now stands alone.
  for (const x of ordered) if (x.title === "Payment methods") x.half = false;

  const net = pnl ? pnl.netProfit ?? pnl.netProfitOnCosted : null;
  return {
    title: "Business performance report",
    fileStem: "business-report",
    kpis: pnl
      ? [
          { label: "Net sales", value: pnl.netSales, kind: "money" },
          { label: "Gross profit", value: pnl.grossProfit, kind: "money" },
          { label: "Gross margin", value: pnl.grossMargin, kind: "pct" },
          { label: "Expenses", value: pnl.expenses, kind: "money" },
          { label: "Net profit", value: net, kind: "money" },
          { label: "Number of sales", value: t.salesCount, kind: "count" },
          { label: "Average sale", value: t.averageSale, kind: "money" },
          { label: "Money collected", value: t.collected, kind: "money" },
        ]
      : base.kpis,
    notes: [
      ...(base.notes ?? []),
      pnl
        ? pnl.netProfit === null
          ? "Some products sold had no cost price, so net profit covers only the sales whose cost is known."
          : "Cost of goods uses each item's cost at the moment it was sold."
        : "Profit figures aren't available yet: the profit reports need a one-time database update. Sales figures are complete.",
    ],
    tables: ordered,
  };
}
