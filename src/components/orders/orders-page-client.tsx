"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import {
  ShoppingCart, Loader2, Calendar, ChevronRight, Search,
  TrendingUp, RotateCcw, Building2, Plus,
} from "lucide-react";
import { CediSign } from "@/components/ui/cedi-sign";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useOrders, type OrderFilters, type OrderListRow } from "@/hooks/use-orders";
import { useBranches } from "@/hooks/use-branches";
import { useAuthStore } from "@/stores/auth-store";
import { ExportReportButton } from "@/components/reports/export-report-button";
import { useSupabase } from "@/hooks/use-supabase";
import { rangeLabel } from "@/lib/reports/export/types";
import {
  methodLabel,
  buildSalesReport,
  fetchReportOrders,
  MAX_REPORT_ORDERS,
} from "@/lib/sales/report/data";
import { salesReportDocument } from "@/lib/sales/report/document";
import { downloadCsv, toCsv } from "@/lib/utils/csv";

const statusColors: Record<string, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  draft: "secondary",
  confirmed: "warning",
  completed: "success",
  refunded: "destructive",
  voided: "destructive",
};

const STATUSES = ["completed", "draft", "confirmed", "refunded", "voided"];
const PAYMENT_METHODS = ["cash", "card", "mobile_money", "bank_transfer", "store_credit"];
const SOURCES = ["pos", "online", "phone"];

const prettyEnum = (v: string) =>
  v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Seed values arrive from report drill-through URLs — sanitize them. */
export type OrdersInitialFilters = {
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  payment?: string;
  source?: string;
};

export function OrdersPageClient({
  initialFilters,
}: {
  initialFilters?: OrdersInitialFilters;
}) {
  const [statusFilter, setStatusFilter] = useState<string>(
    initialFilters?.status &&
      (STATUSES.includes(initialFilters.status) || initialFilters.status === "owing")
      ? initialFilters.status
      : "all"
  );
  const [paymentFilter, setPaymentFilter] = useState<string>(
    initialFilters?.payment && PAYMENT_METHODS.includes(initialFilters.payment)
      ? initialFilters.payment
      : "all"
  );
  const [sourceFilter, setSourceFilter] = useState<string>(
    initialFilters?.source && SOURCES.includes(initialFilters.source)
      ? initialFilters.source
      : "all"
  );
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [dateFrom, setDateFrom] = useState(initialFilters?.dateFrom ?? "");
  const [dateTo, setDateTo] = useState(initialFilters?.dateTo ?? "");

  const currentBranch = useAuthStore((s) => s.currentBranch);
  const isAllBranches = currentBranch === null;
  const { data: branches } = useBranches();
  const branchNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of branches ?? []) m.set(b.id, b.name);
    return m;
  }, [branches]);

  const filters: OrderFilters = {};
  // "Owing" isn't an order status: it's a completed sale with money still due.
  if (statusFilter === "owing") filters.owing = true;
  else if (statusFilter !== "all") filters.status = statusFilter;
  if (paymentFilter !== "all") filters.payment_method = paymentFilter;
  if (sourceFilter !== "all") filters.source = sourceFilter;
  if (dateFrom) filters.date_from = dateFrom;
  if (dateTo) filters.date_to = dateTo;
  // Filtered in the browser as you type; older matches join from the server
  // once typing pauses (see useOrders). Deferred so typing never stutters.
  if (deferredSearch) filters.search = deferredSearch;
  // Scope to current branch when one is picked. Null = All Branches → no filter.
  if (currentBranch) filters.branch_id = currentBranch.id;

  const { data: orders, isLoading, error } = useOrders(filters);
  const supabase = useSupabase();
  const orgCurrency = useAuthStore((s) => s.organisation?.settings?.currency ?? "GHS");

  // The report covers the same sales as the list, described in words on it.
  const { search: _search, ...reportFilters } = filters;
  void _search;
  const filterLabels = [
    statusFilter !== "all" ? `Status: ${statusFilter === "owing" ? "Owing" : prettyEnum(statusFilter === "voided" ? "cancelled" : statusFilter)}` : null,
    paymentFilter !== "all" ? `Payment: ${paymentFilter === "mobile_money" ? "MoMo" : prettyEnum(paymentFilter)}` : null,
    sourceFilter !== "all" ? `Channel: ${prettyEnum(sourceFilter)}` : null,
    deferredSearch ? `Search: "${deferredSearch}"` : null,
  ].filter((x): x is string => Boolean(x));

  // Stats
  const totalRevenue = orders?.filter((o) => o.status === "completed")
    .reduce((sum, o) => sum + o.total_amount, 0) ?? 0;
  const completedCount = orders?.filter((o) => o.status === "completed").length ?? 0;
  const refundedCount = orders?.filter((o) => o.status === "refunded").length ?? 0;
  const avgOrderValue = completedCount > 0 ? totalRevenue / completedCount : 0;

  // How the revenue above was paid: the same completed sales, so the figures
  // add up to it. Cancelled and removed payments aren't 'completed'.
  const paidBy = { cash: 0, mobile_money: 0, other: 0 };
  let owingTotal = 0;
  for (const o of orders ?? []) {
    if (o.status !== "completed") continue;
    owingTotal += Number(o.balance_due ?? 0);
    for (const p of o.paid ?? []) {
      if (p.status !== "completed" || !(Number(p.amount) > 0)) continue;
      const key = p.method === "cash" || p.method === "mobile_money" ? p.method : "other";
      paidBy[key] += Number(p.amount);
    }
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString("en-GH", {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Sales</h1>
          <p className="text-sm text-muted-foreground">
            {isAllBranches
              ? "All transactions across every branch"
              : `Transactions at ${currentBranch?.name ?? "the current branch"}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportReportButton
            what="sales"
            fixedPeriod={rangeLabel(dateFrom, dateTo)}
            disabled={!orders?.length}
            build={async () => {
              const { orders: rows, truncated } = await fetchReportOrders(
                supabase,
                reportFilters,
                deferredSearch ? (orders ?? []).map((o) => o.id) : undefined
              );
              if (!rows.length) return null;
              const report = buildSalesReport(rows);
              return {
                doc: salesReportDocument(report, orgCurrency),
                period: salesPeriod(dateFrom, dateTo, rows),
                filters: filterLabels,
                from: dateFrom || undefined,
                to: dateTo || undefined,
                summary: `${report.orders.length.toLocaleString()} sales included.`,
                warning: truncated
                  ? `Only the newest ${MAX_REPORT_ORDERS.toLocaleString()} sales are included. Narrow the dates for the rest.`
                  : undefined,
              };
            }}
            extras={[
              {
                label: "CSV (raw data)",
                description: "One row per sale, for other software",
                onSelect: () =>
              downloadCsv(
                `orders-${new Date().toISOString().slice(0, 10)}.csv`,
              toCsv(
                (orders ?? []).map((o) => ({
                  id: o.id,
                  created_at: o.created_at,
                  status: o.status,
                  source: o.source,
                  subtotal: o.subtotal,
                  discount_amount: o.discount_amount,
                  tax_amount: o.tax_amount,
                  total_amount: o.total_amount,
                  currency: o.currency,
                  cashier_name: o.profiles
                    ? `${o.profiles.first_name} ${o.profiles.last_name}`.trim()
                    : "",
                  customer_name: o.customers?.name ?? "",
                  branch_name: o.branch_id
                    ? branchNames.get(o.branch_id) ?? ""
                    : "",
                })),
                [
                  { key: "id", header: "Order ID" },
                  { key: "created_at", header: "Date" },
                  { key: "status", header: "Status" },
                  { key: "source", header: "Source" },
                  { key: "subtotal", header: "Subtotal" },
                  { key: "discount_amount", header: "Discount" },
                  { key: "tax_amount", header: "Tax" },
                  { key: "total_amount", header: "Total" },
                  { key: "currency", header: "Currency" },
                  { key: "cashier_name", header: "Cashier" },
                  { key: "customer_name", header: "Customer" },
                  { key: "branch_name", header: "Branch" },
                ]
              )
              ),
              },
            ]}
          />
          {/* Sales made away from the till, entered after the fact. */}
          <Button size="sm" asChild>
            <Link href="/orders/new">
              <Plus className="mr-2 h-4 w-4" />
              Record a sale
            </Link>
          </Button>
        </div>
      </div>

      {/* Stats */}
      {orders && orders.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="type-label text-muted-foreground">Total revenue</p>
                  <p className="mt-1 break-words text-xl font-semibold tracking-tight sm:text-2xl">GH₵ {totalRevenue.toFixed(2)}</p>
                </div>
                <CediSign className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
              </div>
              <dl className="mt-3 space-y-1 border-t border-border pt-3 text-xs">
                <PaidRow label="Cash" amount={paidBy.cash} />
                <PaidRow label="MoMo" amount={paidBy.mobile_money} />
                {/* Only when there is some, so the rows still add up to the total. */}
                {paidBy.other > 0.005 && <PaidRow label="Other" amount={paidBy.other} />}
                {owingTotal > 0.005 && <PaidRow label="Owing" amount={owingTotal} />}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="type-label text-muted-foreground">Completed</p>
                  <p className="mt-1 break-words text-xl font-semibold tracking-tight sm:text-2xl">{completedCount}</p>
                </div>
                <ShoppingCart className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="type-label text-muted-foreground">Avg order value</p>
                  <p className="mt-1 break-words text-xl font-semibold tracking-tight sm:text-2xl">GH₵ {avgOrderValue.toFixed(2)}</p>
                </div>
                <TrendingUp className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="type-label text-muted-foreground">Refunded</p>
                  <p className="mt-1 break-words text-xl font-semibold tracking-tight sm:text-2xl">{refundedCount}</p>
                </div>
                <RotateCcw className="hidden h-5 w-5 shrink-0 text-destructive sm:block" />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search order #, customer, phone or item…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-40">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="owing">Owing</SelectItem>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>{prettyEnum(s)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={paymentFilter} onValueChange={setPaymentFilter}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue placeholder="All payments" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All payments</SelectItem>
            {PAYMENT_METHODS.map((m) => (
              <SelectItem key={m} value={m}>{prettyEnum(m)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sourceFilter} onValueChange={setSourceFilter}>
          <SelectTrigger className="w-full sm:w-36">
            <SelectValue placeholder="All sources" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sources</SelectItem>
            {SOURCES.map((s) => (
              <SelectItem key={s} value={s}>{s === "pos" ? "POS" : prettyEnum(s)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="w-full sm:w-40"
          placeholder="From"
        />
        <Input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="w-full sm:w-40"
          placeholder="To"
        />
      </div>

      {orders && (
        <p className="text-xs text-muted-foreground">
          {orders.length} order{orders.length !== 1 ? "s" : ""}
          {orders.length === 200 && " · showing the latest 200"}
        </p>
      )}

      {/* Order list */}
      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <div className="text-center text-sm text-destructive py-8">{error.message}</div>
      ) : !orders || orders.length === 0 ? (
        <EmptyState
          icon={
            search || statusFilter !== "all" || paymentFilter !== "all" || sourceFilter !== "all" || dateFrom || dateTo
              ? <Search />
              : <ShoppingCart />
          }
          title={
            search || statusFilter !== "all" || paymentFilter !== "all" || sourceFilter !== "all" || dateFrom || dateTo
              ? "No orders match your filters"
              : "No orders yet"
          }
          description={
            search || statusFilter !== "all"
              ? "Try adjusting your search or filters."
              : "Orders will appear here after your first sale."
          }
        />
      ) : (
        <div className="space-y-2">
          {orders.map((order) => (
            <Link key={order.id} href={`/orders/${order.id}`}>
              <Card className="transition-colors hover:bg-accent/40 cursor-pointer">
                <CardContent className="flex items-center justify-between gap-2 p-3 sm:p-4">
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                      <ShoppingCart className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="text-sm font-semibold">
                          GH₵ {order.total_amount.toFixed(2)}
                        </p>
                        <Badge variant={statusColors[order.status] ?? "secondary"}>
                          {order.status}
                        </Badge>
                        {order.status === "completed" && Number(order.balance_due ?? 0) > 0.005 && (
                          <Badge variant="warning">
                            Owes GH₵ {Number(order.balance_due).toFixed(2)}
                          </Badge>
                        )}
                        {paymentMethodsOf(order) && (
                          <Badge variant="outline">{paymentMethodsOf(order)}</Badge>
                        )}
                      </div>
                      {/* What was actually sold. Sits directly under the
                          amount because it's the thing that tells one
                          transaction from another at a glance. */}
                      {order.order_items?.length ? (
                        <p className="mt-0.5 truncate text-xs text-foreground/80">
                          {summariseItems(order.order_items)}
                        </p>
                      ) : null}
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <Calendar className="h-3 w-3 text-muted-foreground" />
                        <span className="text-xs text-muted-foreground">{formatDate(order.created_at)}</span>
                        {order.profiles && (
                          <span className="text-xs text-muted-foreground">
                            by {order.profiles.first_name}
                          </span>
                        )}
                        {isAllBranches && order.branch_id && (
                          <Badge variant="secondary" className="max-w-full text-[10px] py-0 gap-1">
                            <Building2 className="h-2.5 w-2.5" />
                            {branchNames.get(order.branch_id) ?? "Unknown branch"}
                          </Badge>
                        )}
                        {order.customers?.name && (
                          <Badge variant="outline" className="max-w-full text-[10px] py-0">
                            <span className="truncate">{order.customers.name}</span>
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * One line naming what a transaction contained: "2 × Bedsheet, 3 Piece King".
 *
 * Caps at three names and counts the rest, so a fifty-line wholesale order
 * doesn't push the card's own metadata off the row. The quantity prefix is
 * dropped for single units — "Bedsheet" reads better than "1 × Bedsheet".
 * Names come from order_items.product_name, captured at the time of sale.
 */
const MAX_NAMED_ITEMS = 3;

function summariseItems(
  items: { product_name: string; quantity: number }[]
): string {
  const named = items
    .slice(0, MAX_NAMED_ITEMS)
    .map((i) =>
      i.quantity > 1 ? `${formatQty(i.quantity)} × ${i.product_name}` : i.product_name
    )
    .join(", ");

  const rest = items.length - MAX_NAMED_ITEMS;
  return rest > 0 ? `${named} +${rest} more` : named;
}

/** Quantities are numeric(12,4) — show 1.5 as "1.5", not "1.5000". */
function formatQty(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3)));
}

/** The report's period: the picked dates, or the span of the sales found. */
function salesPeriod(from: string, to: string, rows: { created_at: string }[]): string {
  if (from || to) return rangeLabel(from, to);
  const first = rows[rows.length - 1]?.created_at.slice(0, 10);
  const last = rows[0]?.created_at.slice(0, 10);
  return first && last ? rangeLabel(first, last) : "All dates";
}

function PaidRow({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">GH₵ {amount.toFixed(2)}</dd>
    </div>
  );
}

/**
 * How a sale was paid, for its card: "Cash", or "Cash + MoMo" for a split.
 * A cancelled sale's payments no longer count as completed, so it falls back to
 * how it was paid before cancelling.
 */
function paymentMethodsOf(order: OrderListRow): string {
  const paid = (order.paid ?? []).filter((p) => Number(p.amount) > 0);
  const counted = paid.filter((p) => p.status === "completed");
  return [...new Set((counted.length ? counted : paid).map((p) => methodLabel(p.method)))].join(" + ");
}
