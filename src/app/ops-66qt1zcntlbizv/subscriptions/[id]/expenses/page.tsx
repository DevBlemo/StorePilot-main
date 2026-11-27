import Link from "next/link";
import { Receipt } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { loadTenantViewerContext } from "@/lib/admin/tenant-viewer";
import {
  parseTableParams,
  buildSearchClause,
  pageCountFor,
} from "@/lib/admin/table-query";
import {
  AdminTableSearch,
  AdminPagination,
} from "@/components/admin/admin-table-controls";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { SessionRequired } from "@/components/admin/session-required";
import { ReceiptViewButton } from "@/components/admin/receipt-view-button";
import {
  EXPENSE_STATUS_LABEL,
  EXPENSE_STATUS_VARIANT,
  PAYMENT_METHOD_LABEL,
} from "@/lib/expenses/shared";
import type { ExpenseStatus } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

export const metadata = { title: "Expenses · Tenant" };

/**
 * Tenant expense viewer.
 *
 * Read-only, like the finance tab: support staff investigate a tenant's
 * spending, they don't record it on their behalf. Aggregates come from
 * admin_expense_metrics (00079) rather than the tenant report RPCs — those
 * are SECURITY INVOKER and filter on get_tenant_id(), so for an admin they
 * would return zeros while looking like they worked.
 *
 * Sub-views ride on ?view= so the whole module (records, categories, budgets,
 * recurring schedules, spending breakdowns) is reachable without adding four
 * more entries to an already-crowded tab strip.
 */

const VIEWS = ["records", "categories", "budgets", "recurring", "breakdown"] as const;
type View = (typeof VIEWS)[number];

const VIEW_LABEL: Record<View, string> = {
  records: "Expense records",
  categories: "Categories",
  budgets: "Budgets",
  recurring: "Recurring",
  breakdown: "Where it goes",
};

type Metrics = {
  total_spent: number;
  approved_count: number;
  pending_total: number;
  pending_count: number;
  rejected_count: number;
  cancelled_count: number;
  total_count: number;
  with_receipt: number;
  first_expense_date: string | null;
  last_expense_date: string | null;
  largest: {
    id: string;
    reference: string;
    description: string;
    amount: number;
    expense_date: string;
    category_name: string | null;
  } | null;
  by_category: BreakdownRow[];
  by_branch: BreakdownRow[];
  by_payment_method: BreakdownRow[];
  by_staff: BreakdownRow[];
  categories: { total: number; active: number; custom: number };
  budgets: number;
  recurring: { total: number; active: number; overdue: number };
};

type BreakdownRow = { label: string; total: number; count: number };

type ExpenseRow = {
  id: string;
  reference: string;
  description: string;
  amount: number;
  expense_date: string;
  status: ExpenseStatus;
  payment_method: string;
  vendor_name: string | null;
  receipt_path: string | null;
  notes: string | null;
  rejection_reason: string | null;
  cancel_reason: string | null;
  created_at: string;
  approved_at: string | null;
  category: { name: string } | null;
  branch: { name: string } | null;
  creator: { first_name: string; last_name: string } | null;
  approver: { first_name: string; last_name: string } | null;
};

function money(n: number | null | undefined): string {
  return `GH₵ ${Number(n ?? 0).toLocaleString("en-GH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function day(iso: string | null): string {
  if (!iso) return "—";
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-GH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function stamp(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("en-GH") : "—";
}

function person(p: { first_name: string; last_name: string } | null): string {
  if (!p) return "—";
  return `${p.first_name} ${p.last_name}`.trim() || "—";
}

export default async function OrgExpensesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; page?: string; view?: string; status?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await loadTenantViewerContext(id);
  const table = parseTableParams(sp);

  const view: View = VIEWS.includes(sp.view as View) ? (sp.view as View) : "records";
  const statusFilter = sp.status ?? "all";

  // Aggregates + the active sub-view's rows. Everything is skipped without a
  // session so a viewer never issues a tenant query it isn't entitled to make.
  let metrics: Metrics | null = null;
  let metricsError: string | null = null;
  let expenses: ExpenseRow[] = [];
  let total = 0;
  let categories: {
    id: string;
    name: string;
    description: string | null;
    is_system: boolean;
    is_active: boolean;
    created_at: string;
  }[] = [];
  let budgets: {
    id: string;
    branch_name: string | null;
    category_name: string | null;
    period_type: string;
    amount: number;
    spent: number;
    pct_used: number;
    period_start: string;
    period_end: string;
  }[] = [];
  let recurring: {
    id: string;
    name: string;
    amount: number;
    frequency: string;
    next_due_date: string;
    is_active: boolean;
    end_date: string | null;
    last_recorded_at: string | null;
    vendor_name: string | null;
    category: { name: string } | null;
    branch: { name: string } | null;
  }[] = [];

  if (ctx.sessionActive) {
    const { data: metricsData, error: mErr } = await ctx.supabase.rpc(
      "admin_expense_metrics",
      { p_org_id: ctx.orgId, p_from: null, p_to: null }
    );
    if (mErr) metricsError = mErr.message;
    else metrics = metricsData as Metrics;

    if (view === "records") {
      let query = ctx.supabase
        .from("expenses")
        .select(
          `id, reference, description, amount, expense_date, status, payment_method,
           vendor_name, receipt_path, notes, rejection_reason, cancel_reason,
           created_at, approved_at,
           category:expense_categories(name),
           branch:branches(name),
           creator:profiles!expenses_created_by_fkey(first_name, last_name),
           approver:profiles!expenses_approved_by_fkey(first_name, last_name)`,
          { count: "exact" }
        )
        .eq("org_id", ctx.orgId);

      if (statusFilter !== "all") query = query.eq("status", statusFilter);

      const clause = buildSearchClause(table.q, {
        text: ["reference", "description", "vendor_name", "notes"],
        numeric: ["amount"],
        uuid: ["id"],
      });
      if (clause) query = query.or(clause);

      const result = await query
        .order("expense_date", { ascending: false })
        .order("created_at", { ascending: false })
        .range(table.from, table.to);

      expenses = (result.data as unknown as ExpenseRow[] | null) ?? [];
      total = result.count ?? 0;
    }

    if (view === "categories") {
      const { data } = await ctx.supabase
        .from("expense_categories")
        .select("id, name, description, is_system, is_active, created_at")
        .eq("org_id", ctx.orgId)
        .order("sort_order")
        .order("name");
      categories = data ?? [];
    }

    if (view === "budgets") {
      const { data } = await ctx.supabase.rpc("admin_budget_utilization", {
        p_org_id: ctx.orgId,
      });
      budgets = (data as typeof budgets | null) ?? [];
    }

    if (view === "recurring") {
      const { data } = await ctx.supabase
        .from("recurring_expenses")
        .select(
          `id, name, amount, frequency, next_due_date, is_active, end_date,
           last_recorded_at, vendor_name,
           category:expense_categories(name), branch:branches(name)`
        )
        .eq("org_id", ctx.orgId)
        .order("next_due_date")
        .limit(200);
      recurring = (data as unknown as typeof recurring | null) ?? [];
    }
  }

  const base = adminPath(`/subscriptions/${ctx.subscriptionId}/expenses`);

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={ctx.subscriptionId}
        orgName={ctx.orgName}
        orgSlug={ctx.orgSlug}
        active="expenses"
        sessionActive={ctx.sessionActive}
      />

      {!ctx.sessionActive ? (
        <SessionRequired
          subscriptionId={ctx.subscriptionId}
          subject="expense records"
        />
      ) : metricsError ? (
        <Card className="border-destructive/30 bg-danger-subtle">
          <CardContent className="space-y-2 p-6 text-sm">
            <p className="font-medium">Expense figures couldn&apos;t be loaded.</p>
            <p className="text-muted-foreground">
              This tab needs migration 00079 (admin_expense_metrics). Reported
              error: {metricsError}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Whole-org figures — all time, independent of the table below. */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="type-label text-muted-foreground">
                  Approved spending, all time
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{money(metrics?.total_spent)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="type-label text-muted-foreground">
                  Expenses recorded · {metrics?.with_receipt ?? 0} with a receipt
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{metrics?.total_count ?? 0}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="type-label text-muted-foreground">
                  Awaiting approval ({metrics?.pending_count ?? 0})
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                  {money(metrics?.pending_total)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="type-label text-muted-foreground">
                  Active recurring
                  {metrics?.recurring.overdue
                    ? ` · ${metrics.recurring.overdue} overdue`
                    : ""}
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                  {metrics?.recurring.active ?? 0}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>
              Activity {day(metrics?.first_expense_date ?? null)} –{" "}
              {day(metrics?.last_expense_date ?? null)}
            </span>
            <span>
              {metrics?.categories.active ?? 0} active categories (
              {metrics?.categories.custom ?? 0} custom)
            </span>
            <span>{metrics?.budgets ?? 0} active budgets</span>
            {(metrics?.rejected_count ?? 0) > 0 && (
              <span>{metrics?.rejected_count} rejected</span>
            )}
            {(metrics?.cancelled_count ?? 0) > 0 && (
              <span>{metrics?.cancelled_count} cancelled</span>
            )}
          </div>

          {/* Sub-view switcher */}
          <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden">
            {VIEWS.map((v) => (
              <Link
                key={v}
                href={v === "records" ? base : `${base}?view=${v}`}
                className={`relative -mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                  view === v
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {VIEW_LABEL[v]}
              </Link>
            ))}
          </nav>

          {view === "records" && (
            <>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="w-full sm:max-w-md">
                  <AdminTableSearch
                    placeholder="Search reference, description, vendor, amount…"
                    hint="Matches any of: reference, description, vendor, notes, amount, id."
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {(["all", "pending", "approved", "rejected", "cancelled"] as const).map(
                    (s) => (
                      <Link
                        key={s}
                        href={
                          s === "all"
                            ? base
                            : `${base}?status=${s}${table.q ? `&q=${encodeURIComponent(table.q)}` : ""}`
                        }
                        className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors sm:py-1 ${
                          statusFilter === s
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {s === "all"
                          ? "All"
                          : EXPENSE_STATUS_LABEL[s as ExpenseStatus]}
                      </Link>
                    )
                  )}
                </div>
              </div>

              <Card>
                <CardContent className="p-0">
                  <div className="sp-table-scroll">
                    <table className="w-full min-w-4xl text-sm">
                      <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2">Date</th>
                          <th className="px-4 py-2">Reference</th>
                          <th className="px-4 py-2">Description</th>
                          <th className="px-4 py-2">Category</th>
                          <th className="px-4 py-2">Branch</th>
                          <th className="px-4 py-2">Paid with</th>
                          <th className="px-4 py-2">Recorded by</th>
                          <th className="px-4 py-2">Status</th>
                          <th className="px-4 py-2 text-right">Amount</th>
                          <th className="w-10 px-2 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {expenses.map((e) => (
                          <tr key={e.id} className="align-top">
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {day(e.expense_date)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">
                              {e.reference}
                            </td>
                            <td className="max-w-64 px-4 py-2.5">
                              <p className="font-medium text-foreground">
                                {e.description}
                              </p>
                              {e.vendor_name && (
                                <p className="text-xs text-muted-foreground">
                                  to {e.vendor_name}
                                </p>
                              )}
                              {e.status === "rejected" && e.rejection_reason && (
                                <p className="text-xs text-destructive">
                                  Rejected: {e.rejection_reason}
                                </p>
                              )}
                              {e.status === "cancelled" && e.cancel_reason && (
                                <p className="text-xs text-muted-foreground">
                                  Cancelled: {e.cancel_reason}
                                </p>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {e.category?.name ?? "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {e.branch?.name ?? "Whole business"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {PAYMENT_METHOD_LABEL[e.payment_method] ??
                                e.payment_method}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              <p>{person(e.creator)}</p>
                              <p className="text-xs text-muted-foreground">
                                {stamp(e.created_at)}
                              </p>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              <Badge
                                variant={
                                  EXPENSE_STATUS_VARIANT[e.status] ?? "secondary"
                                }
                              >
                                {EXPENSE_STATUS_LABEL[e.status] ?? e.status}
                              </Badge>
                              {e.status === "approved" && e.approver && (
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  by {person(e.approver)}
                                </p>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums">
                              {money(e.amount)}
                            </td>
                            <td className="px-2 py-2.5">
                              {e.receipt_path && (
                                <ReceiptViewButton
                                  expenseId={e.id}
                                  reference={e.reference}
                                />
                              )}
                            </td>
                          </tr>
                        ))}
                        {expenses.length === 0 && (
                          <tr>
                            <td colSpan={10}>
                              <EmptyState
                                icon={<Receipt />}
                                title="No expenses"
                                description={table.q
                                ? `No expenses match “${table.q}”.`
                                : statusFilter !== "all"
                                  ? `No ${statusFilter} expenses.`
                                  : "This organisation has not recorded any expenses yet."}
                              />
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <AdminPagination
                    page={table.page}
                    pageCount={pageCountFor(total, table.pageSize)}
                    total={total}
                    pageSize={table.pageSize}
                    label="expenses"
                  />
                </CardContent>
              </Card>
            </>
          )}

          {view === "categories" && (
            <Card>
              <CardContent className="p-0">
                <div className="sp-table-scroll">
                  <table className="w-full min-w-2xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Category</th>
                        <th className="px-4 py-2">Origin</th>
                        <th className="px-4 py-2">State</th>
                        <th className="px-4 py-2">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {categories.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-foreground">{c.name}</p>
                            {c.description && (
                              <p className="text-xs text-muted-foreground">
                                {c.description}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            {c.is_system ? (
                              <Badge variant="secondary">Default</Badge>
                            ) : (
                              <Badge variant="outline">Custom</Badge>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            {c.is_active ? (
                              <Badge variant="success">Active</Badge>
                            ) : (
                              <Badge variant="outline">Inactive</Badge>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {stamp(c.created_at)}
                          </td>
                        </tr>
                      ))}
                      {categories.length === 0 && (
                        <tr>
                          <td
                            colSpan={4}
                            className="px-4 py-12 text-center text-muted-foreground"
                          >
                            No expense categories exist for this organisation.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {view === "budgets" && (
            <Card>
              <CardContent className="space-y-4 p-6">
                {budgets.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    This organisation has not set any spending budgets.
                  </p>
                ) : (
                  budgets.map((b) => (
                    <div key={b.id}>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                          {b.category_name ?? "All spending"}
                          {b.branch_name && (
                            <span className="text-muted-foreground">
                              · {b.branch_name}
                            </span>
                          )}
                          {b.pct_used >= 100 ? (
                            <Badge variant="destructive">Over budget</Badge>
                          ) : b.pct_used >= 90 ? (
                            <Badge variant="destructive">
                              {b.pct_used.toFixed(0)}% used
                            </Badge>
                          ) : b.pct_used >= 75 ? (
                            <Badge variant="warning">
                              {b.pct_used.toFixed(0)}% used
                            </Badge>
                          ) : null}
                        </p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                          {money(b.spent)} of {money(b.amount)} · {b.period_type}
                        </p>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className={`h-full rounded-full ${
                            b.pct_used >= 90
                              ? "bg-destructive"
                              : b.pct_used >= 75
                                ? "bg-warning"
                                : "bg-primary"
                          }`}
                          style={{ width: `${Math.min(b.pct_used, 100)}%` }}
                        />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {b.period_start} – {b.period_end}
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}

          {view === "recurring" && (
            <Card>
              <CardContent className="p-0">
                <div className="sp-table-scroll">
                  <table className="w-full min-w-3xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Name</th>
                        <th className="px-4 py-2">Category</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2">Frequency</th>
                        <th className="px-4 py-2">Next due</th>
                        <th className="px-4 py-2">Last recorded</th>
                        <th className="px-4 py-2">State</th>
                        <th className="px-4 py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {recurring.map((r) => {
                        const overdue =
                          r.is_active &&
                          r.next_due_date < new Date().toISOString().split("T")[0];
                        return (
                          <tr key={r.id}>
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-foreground">{r.name}</p>
                              {r.vendor_name && (
                                <p className="text-xs text-muted-foreground">
                                  to {r.vendor_name}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-2.5">{r.category?.name ?? "—"}</td>
                            <td className="px-4 py-2.5">
                              {r.branch?.name ?? "Whole business"}
                            </td>
                            <td className="px-4 py-2.5">{r.frequency}</td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {day(r.next_due_date)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                              {stamp(r.last_recorded_at)}
                            </td>
                            <td className="px-4 py-2.5">
                              {!r.is_active ? (
                                <Badge variant="outline">Paused</Badge>
                              ) : overdue ? (
                                <Badge variant="destructive">Overdue</Badge>
                              ) : (
                                <Badge variant="success">Active</Badge>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums">
                              {money(r.amount)}
                            </td>
                          </tr>
                        );
                      })}
                      {recurring.length === 0 && (
                        <tr>
                          <td
                            colSpan={8}
                            className="px-4 py-12 text-center text-muted-foreground"
                          >
                            No recurring expenses are set up.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {view === "breakdown" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <BreakdownCard
                title="By category"
                rows={metrics?.by_category ?? []}
                total={metrics?.total_spent ?? 0}
              />
              <BreakdownCard
                title="By branch"
                rows={metrics?.by_branch ?? []}
                total={metrics?.total_spent ?? 0}
              />
              <BreakdownCard
                title="By payment method"
                rows={metrics?.by_payment_method ?? []}
                total={metrics?.total_spent ?? 0}
                relabel
              />
              <BreakdownCard
                title="By staff member"
                rows={metrics?.by_staff ?? []}
                total={metrics?.total_spent ?? 0}
              />
              {metrics?.largest && (
                <Card className="lg:col-span-2">
                  <CardContent className="pt-6 text-sm">
                    <p className="type-label text-muted-foreground">
                      Largest single expense
                    </p>
                    <p className="mt-1 text-lg font-semibold">
                      {money(metrics.largest.amount)} — {metrics.largest.description}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {metrics.largest.reference} · {day(metrics.largest.expense_date)}
                      {metrics.largest.category_name
                        ? ` · ${metrics.largest.category_name}`
                        : ""}
                    </p>
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function BreakdownCard({
  title,
  rows,
  total,
  relabel = false,
}: {
  title: string;
  rows: BreakdownRow[];
  total: number;
  relabel?: boolean;
}) {
  const max = rows[0]?.total ?? 0;
  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <p className="type-label text-muted-foreground">
          {title}
        </p>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nothing recorded yet.
          </p>
        ) : (
          rows.map((r) => {
            const label = relabel ? PAYMENT_METHOD_LABEL[r.label] ?? r.label : r.label;
            const pct = total > 0 ? (r.total / total) * 100 : 0;
            return (
              <div key={r.label}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <p className="truncate text-foreground">{label}</p>
                  <p className="shrink-0 tabular-nums">
                    {money(r.total)}
                    <span className="ml-1.5 text-xs text-muted-foreground">
                      {pct.toFixed(1)}%
                    </span>
                  </p>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{
                      width: `${max > 0 ? Math.max((r.total / max) * 100, 2) : 0}%`,
                    }}
                  />
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
