import Link from "next/link";
import { FileText } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { loadTenantViewerContext } from "@/lib/admin/tenant-viewer";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { SessionRequired } from "@/components/admin/session-required";
import {
  parseTableParams,
  pageCountFor,
} from "@/lib/admin/table-query";
import { AdminPagination } from "@/components/admin/admin-table-controls";
import { adminPath } from "@/lib/admin/paths";

/**
 * The money side of one organisation: what they took, how it was tendered,
 * and what is still owed to them.
 *
 * Payments rather than orders, because an order is what was agreed and a
 * payment is what actually arrived — the two part company on refunds, failed
 * captures and unpaid invoices, and it is the gap that support gets asked
 * about.
 *
 * Read-only, deliberately: money is corrected by the tenant issuing a refund
 * or crediting an invoice, both of which leave their own record. Editing a
 * payment row from here would put the books somewhere neither side can
 * explain.
 */

const PAGE_SIZE = 60;

/**
 * Sub-views. "summary" is what this page has always shown; the other two
 * exist because invoices were previously capped at 30 rows with no way to
 * page past them, and the loyalty ledger had no admin surface at all despite
 * being the thing customers dispute most after a refund.
 */
const VIEWS = ["summary", "invoices", "loyalty"] as const;
type View = (typeof VIEWS)[number];

const VIEW_LABEL: Record<View, string> = {
  summary: "Summary",
  invoices: "Invoices",
  loyalty: "Loyalty",
};

type PaymentRow = {
  id: string;
  method: string;
  amount: number;
  status: string;
  provider_ref: string | null;
  created_at: string;
  order_id: string;
};

type InvoiceRow = {
  id: string;
  invoice_number: string | null;
  status: string;
  total_amount: number;
  paid_amount: number | null;
  /** Generated column: GREATEST(0, total_amount - paid_amount). */
  balance_amount: number | null;
  due_date: string | null;
  created_at: string;
};

type LedgerRow = {
  id: string;
  event: string;
  points: number;
  amount: number | null;
  notes: string | null;
  created_at: string;
  customer: { name: string } | null;
};

type FullInvoiceRow = InvoiceRow & {
  customer_name: string | null;
  issue_date: string | null;
  currency: string | null;
  is_recurring: boolean;
  cancelled_at: string | null;
  branch: { name: string } | null;
};

export default async function OrgFinancePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string; page?: string; q?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await loadTenantViewerContext(id);
  const table = parseTableParams(sp);

  const view: View = VIEWS.includes(sp.view as View)
    ? (sp.view as View)
    : "summary";

  const [paymentsRes, invoicesRes] = ctx.sessionActive
    ? await Promise.all([
        ctx.supabase
          .from("payments")
          .select("id, method, amount, status, provider_ref, created_at, order_id")
          .eq("org_id", ctx.orgId)
          .order("created_at", { ascending: false })
          .limit(PAGE_SIZE),
        ctx.supabase
          .from("invoices")
          .select(
            "id, invoice_number, status, total_amount, paid_amount, balance_amount, due_date, created_at"
          )
          .eq("org_id", ctx.orgId)
          .order("created_at", { ascending: false })
          .limit(30),
      ])
    : [{ data: null }, { data: null }];

  const payments = (paymentsRes.data as PaymentRow[] | null) ?? [];
  const invoices = (invoicesRes.data as InvoiceRow[] | null) ?? [];

  // Sub-view data. Fetched only for the active view so the summary tab keeps
  // its original two-query cost.
  let fullInvoices: FullInvoiceRow[] = [];
  let invoiceTotal = 0;
  let ledger: LedgerRow[] = [];
  let ledgerTotal = 0;

  if (ctx.sessionActive && view === "invoices") {
    const res = await ctx.supabase
      .from("invoices")
      .select(
        `id, invoice_number, status, total_amount, paid_amount, balance_amount,
         due_date, created_at, customer_name, issue_date, currency, is_recurring,
         cancelled_at, branch:branch_id(name)`,
        { count: "exact" }
      )
      .eq("org_id", ctx.orgId)
      .order("created_at", { ascending: false })
      .range(table.from, table.to);
    fullInvoices = (res.data as unknown as FullInvoiceRow[] | null) ?? [];
    invoiceTotal = res.count ?? 0;
  }

  if (ctx.sessionActive && view === "loyalty") {
    const res = await ctx.supabase
      .from("loyalty_ledger")
      .select(
        "id, event, points, amount, notes, created_at, customer:customer_id(name)",
        { count: "exact" }
      )
      .eq("org_id", ctx.orgId)
      .order("created_at", { ascending: false })
      .range(table.from, table.to);
    ledger = (res.data as unknown as LedgerRow[] | null) ?? [];
    ledgerTotal = res.count ?? 0;
  }

  // Only completed payments count toward takings. Pending and failed rows are
  // shown in the table but must not inflate the figure a support conversation
  // is about to quote back to the customer.
  const settled = payments.filter((p) => p.status === "completed");
  const takings = settled.reduce((sum, p) => sum + Number(p.amount ?? 0), 0);

  const byMethod = new Map<string, { count: number; amount: number }>();
  for (const p of settled) {
    const entry = byMethod.get(p.method) ?? { count: 0, amount: 0 };
    entry.count += 1;
    entry.amount += Number(p.amount ?? 0);
    byMethod.set(p.method, entry);
  }

  // balance_amount is generated by the database as
  // GREATEST(0, total_amount - paid_amount), so an overpayment can't net off
  // against another invoice's debt and understate what is owed.
  const outstanding = invoices.reduce(
    (sum, i) => (i.status === "paid" ? sum : sum + Number(i.balance_amount ?? 0)),
    0
  );

  const money = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={ctx.subscriptionId}
        orgName={ctx.orgName}
        orgSlug={ctx.orgSlug}
        active="finance"
        sessionActive={ctx.sessionActive}
      />

      {!ctx.sessionActive ? (
        <SessionRequired subscriptionId={ctx.subscriptionId} subject="financial records" />
      ) : (
        <>
          <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden">
            {VIEWS.map((v) => (
              <Link
                key={v}
                href={
                  v === "summary"
                    ? adminPath(`/subscriptions/${ctx.subscriptionId}/finance`)
                    : adminPath(`/subscriptions/${ctx.subscriptionId}/finance?view=${v}`)
                }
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

          {view === "invoices" && (
            <Card>
              <CardContent className="p-0">
                <div className="sp-table-scroll">
                  <table className="w-full min-w-3xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Invoice</th>
                        <th className="px-4 py-2">Customer</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2">Issued</th>
                        <th className="px-4 py-2">Due</th>
                        <th className="px-4 py-2">Status</th>
                        <th className="px-4 py-2 text-right">Total</th>
                        <th className="px-4 py-2 text-right">Outstanding</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {fullInvoices.map((i) => {
                        const due = Number(i.balance_amount ?? 0);
                        return (
                          <tr key={i.id}>
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-foreground">
                                {i.invoice_number ?? i.id.slice(0, 8)}
                              </p>
                              {i.is_recurring && (
                                <Badge variant="secondary">Recurring</Badge>
                              )}
                            </td>
                            <td className="px-4 py-2.5">{i.customer_name ?? "—"}</td>
                            <td className="px-4 py-2.5">{i.branch?.name ?? "—"}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                              {i.issue_date
                                ? new Date(i.issue_date).toLocaleDateString()
                                : new Date(i.created_at).toLocaleDateString()}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                              {i.due_date
                                ? new Date(i.due_date).toLocaleDateString()
                                : "—"}
                            </td>
                            <td className="px-4 py-2.5">
                              <Badge
                                variant={
                                  i.status === "paid"
                                    ? "success"
                                    : i.cancelled_at
                                      ? "outline"
                                      : due > 0
                                        ? "warning"
                                        : "secondary"
                                }
                              >
                                {i.cancelled_at ? "cancelled" : i.status}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {money(Number(i.total_amount))}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {due > 0 ? (
                                <span className="text-warning">{money(due)}</span>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {fullInvoices.length === 0 && (
                        <tr>
                          <td colSpan={8}>
                            <EmptyState
                              icon={<FileText />}
                              title="No invoices"
                              description="This organisation has raised no invoices."
                            />
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <AdminPagination
                  page={table.page}
                  pageCount={pageCountFor(invoiceTotal, table.pageSize)}
                  total={invoiceTotal}
                  pageSize={table.pageSize}
                  label="invoices"
                />
              </CardContent>
            </Card>
          )}

          {view === "loyalty" && (
            <Card>
              <CardContent className="p-0">
                <div className="sp-table-scroll">
                  <table className="w-full min-w-2xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">When</th>
                        <th className="px-4 py-2">Customer</th>
                        <th className="px-4 py-2">Event</th>
                        <th className="px-4 py-2">Note</th>
                        <th className="px-4 py-2 text-right">Points</th>
                        <th className="px-4 py-2 text-right">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {ledger.map((l) => (
                        <tr key={l.id}>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {new Date(l.created_at).toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5">{l.customer?.name ?? "—"}</td>
                          <td className="px-4 py-2.5">
                            <Badge
                              variant={
                                l.event === "earn"
                                  ? "success"
                                  : l.event === "redeem"
                                    ? "secondary"
                                    : l.event === "reverse"
                                      ? "destructive"
                                      : "outline"
                              }
                            >
                              {l.event}
                            </Badge>
                          </td>
                          <td className="max-w-64 px-4 py-2.5 text-muted-foreground">
                            {l.notes ?? "—"}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-medium tabular-nums ${
                              l.points < 0 ? "text-destructive" : "text-success"
                            }`}
                          >
                            {l.points > 0 ? "+" : ""}
                            {l.points}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {l.amount === null ? "—" : money(Number(l.amount))}
                          </td>
                        </tr>
                      ))}
                      {ledger.length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className="px-4 py-12 text-center text-muted-foreground"
                          >
                            No loyalty activity recorded.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <AdminPagination
                  page={table.page}
                  pageCount={pageCountFor(ledgerTotal, table.pageSize)}
                  total={ledgerTotal}
                  pageSize={table.pageSize}
                  label="loyalty entries"
                />
              </CardContent>
            </Card>
          )}

          {view === "summary" && (
          <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardContent className="p-4">
                <p className="type-label text-muted-foreground">
                  Settled in last {PAGE_SIZE} payments
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                  {money(takings)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="type-label text-muted-foreground">Payments shown</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                  {payments.length}
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    {settled.length} settled
                  </span>
                </p>
              </CardContent>
            </Card>
            <Card className={outstanding > 0 ? "border-warning/30" : undefined}>
              <CardContent className="p-4">
                <p className="type-label text-muted-foreground">Invoices outstanding</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                  {money(outstanding)}
                </p>
              </CardContent>
            </Card>
          </div>

          {byMethod.size > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">How it was tendered</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-3">
                {[...byMethod].map(([method, v]) => (
                  <div key={method} className="rounded-md border px-3 py-2">
                    <p className="text-xs capitalize text-muted-foreground">
                      {method.replace(/_/g, " ")}
                    </p>
                    <p className="text-sm font-semibold tabular-nums">
                      {money(v.amount)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {v.count} payment{v.count === 1 ? "" : "s"}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Transactions</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-2xl text-sm">
                  <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">When</th>
                      <th className="px-4 py-2 font-medium">Method</th>
                      <th className="px-4 py-2 font-medium">Status</th>
                      <th className="px-4 py-2 font-medium">Reference</th>
                      <th className="px-4 py-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {payments.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                          No payments recorded.
                        </td>
                      </tr>
                    )}
                    {payments.map((p) => (
                      <tr key={p.id} className="hover:bg-accent/20">
                        <td className="px-4 py-2 text-xs text-muted-foreground">
                          {new Date(p.created_at).toLocaleString()}
                          <div className="mt-0.5 font-mono text-[10px]">
                            order {p.order_id.slice(0, 8)}…
                          </div>
                        </td>
                        <td className="px-4 py-2 text-xs capitalize">
                          {p.method.replace(/_/g, " ")}
                        </td>
                        <td className="px-4 py-2">
                          <Badge
                            variant="outline"
                            className={
                              p.status === "completed"
                                ? "border-transparent bg-success-subtle text-success"
                                : p.status === "failed"
                                  ? "border-transparent bg-danger-subtle text-destructive"
                                  : "text-muted-foreground"
                            }
                          >
                            {p.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-2 font-mono text-[11px] text-muted-foreground">
                          {p.provider_ref ?? "—"}
                        </td>
                        <td className="px-4 py-2 text-right font-medium tabular-nums">
                          {money(Number(p.amount))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Invoices</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {invoices.length === 0 ? (
                <p className="px-6 pb-6 text-sm text-muted-foreground">
                  No invoices raised.
                </p>
              ) : (
                <ul className="divide-y">
                  {invoices.map((i) => {
                    const due = Number(i.balance_amount ?? 0);
                    return (
                      <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {i.invoice_number ?? i.id.slice(0, 8)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {i.status}
                            {i.due_date && ` · due ${new Date(i.due_date).toLocaleDateString()}`}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-sm tabular-nums">{money(Number(i.total_amount))}</p>
                          {due > 0 && (
                            <p className="text-[11px] tabular-nums text-warning">
                              {money(due)} outstanding
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
          </>
          )}
        </>
      )}
    </div>
  );
}
