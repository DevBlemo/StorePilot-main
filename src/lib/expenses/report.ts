import type { SupabaseClient } from "@supabase/supabase-js";
import type { BudgetUtilizationRow, ExpenseFilters, ExpenseRow } from "@/hooks/use-expenses";
import { methodLabel } from "@/lib/sales/report/data";
import { fmtDay, plural, type ReportDocument, type ReportTable } from "@/lib/reports/export/types";

/**
 * The expenses report.
 * ─────────────────────────────────────────────────────────────────────────────
 * Spent means approved: that is money that has gone. Pending expenses are
 * shown beside it as "awaiting approval", and rejected or cancelled ones are
 * listed (greyed) but counted in nothing.
 */

export const MAX_REPORT_EXPENSES = 20_000;
const PAGE = 1000;

const SELECT = `*,
  category:expense_categories(name),
  branch:branches(name),
  creator:profiles!expenses_created_by_fkey(first_name, last_name),
  approver:profiles!expenses_approved_by_fkey(first_name, last_name)`;

export async function fetchReportExpenses(
  supabase: SupabaseClient,
  branchId: string | null,
  filters: ExpenseFilters
): Promise<{ rows: ExpenseRow[]; truncated: boolean }> {
  const out: ExpenseRow[] = [];
  for (let from = 0; from < MAX_REPORT_EXPENSES; from += PAGE) {
    let q = supabase
      .from("expenses")
      .select(SELECT)
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    if (branchId) q = q.eq("branch_id", branchId);
    if (filters.category_id && filters.category_id !== "all") q = q.eq("category_id", filters.category_id);
    if (filters.status && filters.status !== "all") q = q.eq("status", filters.status);
    if (filters.payment_method && filters.payment_method !== "all") q = q.eq("payment_method", filters.payment_method);
    if (filters.date_from) q = q.gte("expense_date", filters.date_from);
    if (filters.date_to) q = q.lte("expense_date", filters.date_to);
    if (filters.amount_min != null) q = q.gte("amount", filters.amount_min);
    if (filters.amount_max != null) q = q.lte("amount", filters.amount_max);
    if (filters.recurring_only) q = q.not("recurring_expense_id", "is", null);
    for (const w of (filters.search ?? "").replace(/[,()%\\*]/g, " ").split(/\s+/).filter(Boolean).slice(0, 5)) {
      q = q.or(`description.ilike.%${w}%,reference.ilike.%${w}%,vendor_name.ilike.%${w}%`);
    }
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as ExpenseRow[];
    out.push(...rows);
    if (rows.length < PAGE) return { rows: out, truncated: false };
  }
  return { rows: out, truncated: true };
}

/** Budget use for the report; a report without budgets beats no report. */
export async function fetchReportBudgets(
  supabase: SupabaseClient,
  branchId: string | null
): Promise<BudgetUtilizationRow[]> {
  const { data, error } = await supabase.rpc("report_budget_utilization", { p_branch_id: branchId });
  return error ? [] : ((data ?? []) as BudgetUtilizationRow[]);
}

const STATUS: Record<string, string> = {
  approved: "Approved",
  pending: "Awaiting approval",
  rejected: "Rejected",
  cancelled: "Cancelled",
};
const person = (p: { first_name: string; last_name: string } | null) =>
  p ? `${p.first_name} ${p.last_name}`.trim() : "";

type Agg = { count: number; total: number };
function group(rows: ExpenseRow[], key: (r: ExpenseRow) => string) {
  const m = new Map<string, Agg>();
  for (const r of rows) {
    const k = key(r) || "Not set";
    const a = m.get(k) ?? { count: 0, total: 0 };
    a.count += 1;
    a.total += Number(r.amount);
    m.set(k, a);
  }
  return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
}

export function expensesReportDocument(
  rows: ExpenseRow[],
  opts: { from?: string; to?: string; budgets?: BudgetUtilizationRow[] }
): ReportDocument {
  const spent = rows.filter((r) => r.status === "approved");
  const pending = rows.filter((r) => r.status === "pending");
  const excluded = rows.filter((r) => r.status === "rejected" || r.status === "cancelled");
  const total = spent.reduce((s, r) => s + Number(r.amount), 0);
  const pendingTotal = pending.reduce((s, r) => s + Number(r.amount), 0);
  const largest = [...spent].sort((a, b) => Number(b.amount) - Number(a.amount))[0];

  const days = (() => {
    const from = opts.from ?? spent[spent.length - 1]?.expense_date;
    const to = opts.to ?? spent[0]?.expense_date;
    if (!from || !to) return 1;
    return Math.max(1, Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86_400_000) + 1);
  })();

  const share = (v: number) => (total ? v / total : 0);
  const breakdown = (title: string, header: string, entries: [string, Agg][], extra: Partial<ReportTable> = {}): ReportTable => ({
    title,
    placement: "summary",
    columns: [
      { header, width: 28 },
      { header: "Expenses", kind: "count" },
      { header: "Amount", kind: "money" },
      { header: "Share", kind: "pct" },
      { header: "Average", kind: "money" },
    ],
    rows: entries.map(([k, a]) => [k, a.count, a.total, share(a.total), a.count ? a.total / a.count : 0]),
    total: entries.length > 1 ? ["Total", spent.length, total, 1, spent.length ? total / spent.length : 0] : undefined,
    empty: "No approved expenses in this period.",
    ...extra,
  });

  // A day per row for a month or two; by month for anything longer.
  const byMonth = days > 62;
  const trend = group(spent, (r) => (byMonth ? r.expense_date.slice(0, 7) : r.expense_date)).sort((a, b) =>
    a[0].localeCompare(b[0])
  );

  const branches = group(spent, (r) => r.branch?.name ?? "No branch");

  const tables: ReportTable[] = [
    breakdown("By category", "Category", group(spent, (r) => r.category?.name ?? "Uncategorised")),
    breakdown("By payment method", "Method", group(spent, (r) => methodLabel(r.payment_method)), { half: true }),
    breakdown("By who recorded it", "Recorded by", group(spent, (r) => person(r.creator) || "Unknown"), { half: true }),
    breakdown("Top suppliers", "Supplier", group(spent, (r) => r.vendor_name?.trim() || "").slice(0, 15)),
    ...(branches.length > 1 ? [breakdown("By branch", "Branch", branches)] : []),
    {
      title: byMonth ? "By month" : "By day",
      placement: "summary",
      columns: [
        { header: byMonth ? "Month" : "Day", kind: byMonth ? "text" : "date" },
        { header: "Expenses", kind: "count" },
        { header: "Amount", kind: "money" },
      ],
      rows: trend.map(([k, a]) => [
        byMonth ? new Date(`${k}-15T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : k,
        a.count,
        a.total,
      ]),
      total: ["Total", spent.length, total],
      empty: "No approved expenses in this period.",
    },
    ...(opts.budgets?.length
      ? [
          {
            title: "Budgets (current period)",
            placement: "summary" as const,
            columns: [
              { header: "Budget", width: 28 },
              { header: "Period" },
              { header: "Budget", kind: "money" as const },
              { header: "Spent", kind: "money" as const },
              { header: "Left", kind: "money" as const },
              { header: "Used", kind: "pct" as const },
            ],
            rows: opts.budgets.map((b) => [
              [b.category_name ?? "All categories", b.branch_name].filter(Boolean).join(" · "),
              `${b.period_type[0].toUpperCase()}${b.period_type.slice(1)} (${b.period_start} to ${b.period_end})`,
              Number(b.amount),
              Number(b.spent),
              Number(b.amount) - Number(b.spent),
              Number(b.pct_used) / 100,
            ]),
          },
        ]
      : []),
    {
      title: "All expenses",
      sheet: "Expenses",
      placement: "detail",
      mutedRows: rows.flatMap((r, i) => (r.status === "rejected" || r.status === "cancelled" ? [i] : [])),
      columns: [
        { header: "Date", kind: "date" },
        { header: "Reference", width: 14 },
        { header: "Description", width: 34, pdfWidth: 150 },
        { header: "Category", width: 20 },
        { header: "Supplier", width: 20 },
        { header: "Paid by", width: 13 },
        { header: "Amount", kind: "money" },
        { header: "Status", width: 16 },
        { header: "Branch", width: 16 },
        { header: "Recorded by", width: 18 },
        { header: "Approved by", width: 18 },
        { header: "Recurring", width: 10 },
        { header: "Receipt", width: 9 },
        { header: "Notes", width: 34 },
      ],
      rows: rows.map((r) => [
        r.expense_date,
        r.reference,
        r.description,
        r.category?.name ?? "",
        r.vendor_name ?? "",
        methodLabel(r.payment_method),
        Number(r.amount),
        STATUS[r.status] ?? r.status,
        r.branch?.name ?? "",
        person(r.creator),
        person(r.approver),
        r.recurring_expense_id ? "Yes" : "",
        r.receipt_path ? "Attached" : "",
        [r.notes, r.rejection_reason && `Rejected: ${r.rejection_reason}`, r.cancel_reason && `Cancelled: ${r.cancel_reason}`]
          .filter(Boolean)
          .join(" · "),
      ]),
      total: ["Total approved", null, null, null, null, null, total, null, null, null, null, null, null, null],
    },
  ];

  return {
    title: "Expenses report",
    fileStem: "expenses-report",
    kpis: [
      { label: "Total spent", value: total, kind: "money" },
      { label: "Number of expenses", value: spent.length, kind: "count" },
      { label: "Average expense", value: spent.length ? total / spent.length : 0, kind: "money" },
      { label: "Daily average", value: total / days, kind: "money" },
      { label: "Awaiting approval", value: pendingTotal, kind: "money" },
      { label: "Expenses awaiting approval", value: pending.length, kind: "count" },
      { label: "Largest expense", value: largest ? Number(largest.amount) : 0, kind: "money" },
      { label: "Categories used", value: new Set(spent.map((r) => r.category_id)).size, kind: "count" },
    ],
    notes: [
      [
        largest ? `Largest: ${largest.description} (${largest.category?.name ?? "Uncategorised"}, ${fmtDay(largest.expense_date)})` : null,
        excluded.length ? `${plural(excluded.length, "rejected or cancelled expense")} listed but not counted` : null,
        "Spent counts approved expenses only",
      ]
        .filter(Boolean)
        .join(" · "),
    ],
    tables,
  };
}
