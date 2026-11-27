import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProductWithCategory } from "@/hooks/use-products";
import { plural, type ReportDocument, type ReportTable } from "@/lib/reports/export/types";
import { productIssues } from "./completeness";

/**
 * The products report: what is in the catalogue, what it is worth on the
 * shelf, and how it sold over the chosen period.
 * ─────────────────────────────────────────────────────────────────────────────
 * Stock comes from the inventory the Products page already shows (this
 * branch, or every branch). Sales are completed and refunded orders in the
 * period, in base units, so a box sold counts as the packets it held, the
 * same unit stock is kept in.
 */

const PAGE = 1000;
export const MAX_REPORT_LINES = 50_000;

export type SoldLine = {
  product_id: string;
  base_quantity: number | null;
  quantity: number;
  total_amount: number;
  discount_amount: number;
  orders: { created_at: string };
};

export async function fetchSoldLines(
  supabase: SupabaseClient,
  opts: { branchId: string | null; from?: string; to?: string }
): Promise<{ lines: SoldLine[]; truncated: boolean }> {
  const out: SoldLine[] = [];
  for (let start = 0; start < MAX_REPORT_LINES; start += PAGE) {
    let q = supabase
      .from("order_items")
      .select("product_id, base_quantity, quantity, total_amount, discount_amount, orders!inner(created_at, status, branch_id)")
      .in("orders.status", ["completed", "refunded"])
      .order("id")
      .range(start, start + PAGE - 1);
    if (opts.branchId) q = q.eq("orders.branch_id", opts.branchId);
    if (opts.from) q = q.gte("orders.created_at", opts.from);
    if (opts.to) q = q.lte("orders.created_at", `${opts.to}T23:59:59`);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as SoldLine[];
    out.push(...rows);
    if (rows.length < PAGE) return { lines: out, truncated: false };
  }
  return { lines: out, truncated: true };
}

type Stock = { quantity: number; reorderPoint: number };

export function productsReportDocument(
  products: ProductWithCategory[],
  stock: Map<string, Stock>,
  lines: SoldLine[],
  opts: { periodDays: number | null; periodLabel: string }
): ReportDocument {
  const sold = new Map<string, { qty: number; revenue: number; discount: number; sales: number; last: string }>();
  for (const l of lines) {
    const s = sold.get(l.product_id) ?? { qty: 0, revenue: 0, discount: 0, sales: 0, last: "" };
    s.qty += Number(l.base_quantity ?? l.quantity);
    s.revenue += Number(l.total_amount);
    s.discount += Number(l.discount_amount);
    s.sales += 1;
    if (l.orders.created_at > s.last) s.last = l.orders.created_at;
    sold.set(l.product_id, s);
  }

  const rows = products.map((p) => {
    const st = stock.get(p.id);
    const qty = p.track_inventory ? Math.max(0, st?.quantity ?? 0) : null;
    const cost = Number(p.cost_price ?? 0);
    const price = Number(p.base_price ?? 0);
    const s = sold.get(p.id);
    const unitsSold = s?.qty ?? 0;
    const revenue = s?.revenue ?? 0;
    const daily = opts.periodDays ? unitsSold / opts.periodDays : null;
    const status = !p.track_inventory
      ? "Not tracked"
      : (st?.quantity ?? 0) <= 0
        ? "Out of stock"
        : st && st.reorderPoint > 0 && st.quantity <= st.reorderPoint
          ? "Low stock"
          : "In stock";
    return {
      p,
      missing: productIssues(p, st).map((i) => i.label).join(", "),
      qty,
      cost,
      price,
      margin: price > 0 && cost > 0 ? (price - cost) / price : null,
      stockValue: qty !== null ? qty * cost : 0,
      salesValue: qty !== null ? qty * price : 0,
      unitsSold,
      revenue,
      discount: s?.discount ?? 0,
      salesCount: s?.sales ?? 0,
      profit: cost > 0 ? revenue - unitsSold * cost : null,
      last: s?.last ?? "",
      cover: daily && qty !== null && daily > 0 ? qty / daily : null,
      status,
      reorderPoint: st?.reorderPoint ?? 0,
    };
  });

  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
  const stockValue = sum((r) => r.stockValue);
  const salesValue = sum((r) => r.salesValue);
  const revenue = sum((r) => r.revenue);
  const unitsSold = sum((r) => r.unitsSold);
  const profitKnown = rows.filter((r) => r.profit !== null);
  const outOfStock = rows.filter((r) => r.status === "Out of stock");
  const low = rows.filter((r) => r.status === "Low stock");
  const noCost = rows.filter((r) => !(r.cost > 0));
  const unsold = rows.filter((r) => r.unitsSold === 0);

  const byCategory = new Map<string, { products: number; units: number; value: number; sold: number; revenue: number }>();
  for (const r of rows) {
    const k = r.p.categories?.name ?? "Uncategorised";
    const c = byCategory.get(k) ?? { products: 0, units: 0, value: 0, sold: 0, revenue: 0 };
    c.products += 1;
    c.units += r.qty ?? 0;
    c.value += r.stockValue;
    c.sold += r.unitsSold;
    c.revenue += r.revenue;
    byCategory.set(k, c);
  }

  const name = (r: (typeof rows)[number]) => r.p.name;
  const tables: ReportTable[] = [
    {
      title: "By category",
      placement: "summary",
      columns: [
        { header: "Category", width: 26 },
        { header: "Products", kind: "count" },
        { header: "In stock", kind: "qty" },
        { header: "Stock value", kind: "money" },
        { header: "Units sold", kind: "qty" },
        { header: "Revenue", kind: "money" },
        { header: "Share of revenue", kind: "pct" },
      ],
      rows: [...byCategory.entries()]
        .sort((a, b) => b[1].revenue - a[1].revenue || b[1].value - a[1].value)
        .map(([k, c]) => [k, c.products, c.units, c.value, c.sold, c.revenue, revenue ? c.revenue / revenue : 0]),
      total: ["Total", rows.length, sum((r) => r.qty ?? 0), stockValue, unitsSold, revenue, revenue ? 1 : 0],
    },
    {
      title: `Best sellers (${opts.periodLabel})`,
      placement: "summary",
      columns: [
        { header: "Product", width: 34 },
        { header: "Category" },
        { header: "Units sold", kind: "qty" },
        { header: "Revenue", kind: "money" },
        { header: "Gross profit", kind: "money" },
        { header: "In stock", kind: "qty" },
      ],
      rows: [...rows]
        .filter((r) => r.revenue > 0)
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 15)
        .map((r) => [name(r), r.p.categories?.name ?? "", r.unitsSold, r.revenue, r.profit, r.qty]),
      empty: "Nothing sold in this period.",
    },
    {
      title: "Running low or out of stock",
      placement: "summary",
      columns: [
        { header: "Product", width: 34 },
        { header: "Status" },
        { header: "In stock", kind: "qty" },
        { header: "Reorder at", kind: "qty" },
        { header: "Sold in period", kind: "qty" },
        { header: "Days of stock left", kind: "qty" },
      ],
      rows: [...outOfStock, ...low]
        .sort((a, b) => b.unitsSold - a.unitsSold)
        .slice(0, 30)
        .map((r) => [name(r), r.status, r.qty, r.reorderPoint, r.unitsSold, r.cover]),
      empty: "Everything tracked is in stock.",
    },
    {
      title: "Slow movers (in stock, nothing sold)",
      placement: "summary",
      columns: [
        { header: "Product", width: 34 },
        { header: "Category" },
        { header: "In stock", kind: "qty" },
        { header: "Stock value", kind: "money" },
        { header: "Price", kind: "money" },
      ],
      rows: rows
        .filter((r) => r.unitsSold === 0 && (r.qty ?? 0) > 0)
        .sort((a, b) => b.stockValue - a.stockValue)
        .slice(0, 20)
        .map((r) => [name(r), r.p.categories?.name ?? "", r.qty, r.stockValue, r.price]),
      empty: "Every product in stock sold at least once.",
    },
    {
      title: "Products with incomplete details",
      placement: "summary",
      columns: [
        { header: "Product", width: 34 },
        { header: "Missing or wrong", width: 46 },
        { header: "In stock", kind: "qty" },
      ],
      rows: rows.filter((r) => r.missing && r.p.is_active).map((r) => [name(r), r.missing, r.qty]),
      empty: "Every product has a price, cost and category.",
    },
    {
      title: "All products",
      sheet: "Products",
      placement: "detail",
      mutedRows: rows.flatMap((r, i) => (r.p.is_active ? [] : [i])),
      columns: [
        { header: "Product", width: 34, pdfWidth: 130 },
        { header: "Category", width: 18 },
        { header: "Unit", width: 9 },
        { header: "Cost price", kind: "money" },
        { header: "Selling price", kind: "money" },
        { header: "Margin", kind: "pct" },
        { header: "Tax rate", kind: "pct", width: 9 },
        { header: "In stock", kind: "qty" },
        { header: "Reorder at", kind: "qty" },
        { header: "Stock status", width: 13 },
        { header: "Stock value", kind: "money" },
        { header: "Retail value", kind: "money" },
        { header: "Units sold", kind: "qty" },
        { header: "Sales", kind: "count", width: 8 },
        { header: "Revenue", kind: "money" },
        { header: "Discounts", kind: "money" },
        { header: "Gross profit", kind: "money" },
        { header: "Last sold", kind: "date" },
        { header: "Days of stock left", kind: "qty", width: 12 },
        { header: "Active", width: 8 },
        { header: "Missing details", width: 40 },
      ],
      rows: rows.map((r) => [
        r.p.name,
        r.p.categories?.name ?? "",
        r.p.unit,
        r.cost || null,
        r.price,
        r.margin,
        Number(r.p.tax_rate ?? 0) > 1 ? Number(r.p.tax_rate) / 100 : Number(r.p.tax_rate ?? 0),
        r.qty,
        r.p.track_inventory ? r.reorderPoint : null,
        r.status,
        r.stockValue,
        r.salesValue,
        r.unitsSold,
        r.salesCount,
        r.revenue,
        r.discount,
        r.profit,
        r.last ? r.last.slice(0, 10) : "",
        r.cover,
        r.p.is_active ? "Yes" : "Archived",
        r.missing,
      ]),
      total: [
        "Total", null, null, null, null, null, null, sum((r) => r.qty ?? 0), null, null,
        stockValue, salesValue, unitsSold, sum((r) => r.salesCount), revenue, sum((r) => r.discount),
        profitKnown.reduce((a, r) => a + (r.profit ?? 0), 0), null, null, null, null,
      ],
      excelOnly: true,
    },
    {
      title: "All products",
      placement: "detail",
      pdfOnly: true,
      mutedRows: rows.flatMap((r, i) => (r.p.is_active ? [] : [i])),
      columns: [
        { header: "Product", pdfWidth: 160 },
        { header: "Category" },
        { header: "Cost", kind: "money" },
        { header: "Price", kind: "money" },
        { header: "Margin", kind: "pct" },
        { header: "In stock", kind: "qty" },
        { header: "Stock value", kind: "money" },
        { header: "Sold", kind: "qty" },
        { header: "Revenue", kind: "money" },
        { header: "Status" },
      ],
      rows: rows.map((r) => [
        r.p.name, r.p.categories?.name ?? "", r.cost || null, r.price, r.margin, r.qty, r.stockValue, r.unitsSold, r.revenue, r.status,
      ]),
      total: ["Total", null, null, null, null, sum((r) => r.qty ?? 0), stockValue, unitsSold, revenue, null],
    },
  ];

  return {
    title: "Products report",
    fileStem: "products-report",
    kpis: [
      { label: "Products", value: rows.length, kind: "count" },
      { label: "Stock value (cost)", value: stockValue, kind: "money" },
      { label: "Retail value of stock", value: salesValue, kind: "money" },
      { label: "Potential profit in stock", value: salesValue - stockValue, kind: "money" },
      { label: `Units sold`, value: unitsSold, kind: "qty" },
      { label: `Revenue`, value: revenue, kind: "money" },
      { label: "Out of stock", value: outOfStock.length, kind: "count" },
      { label: "Running low", value: low.length, kind: "count" },
    ],
    notes: [
      [
        `Sales figures cover ${opts.periodLabel.toLowerCase()}`,
        `${plural(unsold.length, "product")} had no sales`,
        noCost.length
          ? `${plural(noCost.length, "product")} ${noCost.length === 1 ? "has" : "have"} no cost price, so ${noCost.length === 1 ? "its" : "their"} stock value and profit are left out`
          : null,
      ]
        .filter(Boolean)
        .join(" · "),
    ],
    tables,
  };
}
