"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  History,
  Loader2,
  Receipt,
  Search,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  orderKeys,
  startOfYesterday,
  useOrders,
  useOrder,
  useOwingOrders,
  type OrderListRow,
} from "@/hooks/use-orders";
import { useRoles } from "@/hooks/use-roles";
import { useAuthStore } from "@/stores/auth-store";
import { usePosSessionStore } from "@/stores/pos-session-store";
import { canRoleRefund } from "@/lib/auth/permissions";
import { RefundDialog } from "@/components/orders/refund-dialog";
import { ExportReportButton, type PeriodChoice } from "@/components/reports/export-report-button";
import { useSupabase } from "@/hooks/use-supabase";
import { rangeLabel } from "@/lib/reports/export/types";
import { buildSalesReport, fetchReportOrders } from "@/lib/sales/report/data";
import { cashierReportDocument, fetchCashierExtras } from "@/lib/sales/report/cashier";
import { TransactionDetailSheet } from "@/components/pos/transaction-detail-sheet";
import { SendReceiptDialog } from "@/components/receipts/send-receipt-dialog";
import { receiptFromOrder } from "@/lib/receipts/from-order";
import { PaymentDialog } from "@/components/pos/payment-dialog";
import { recordBalancePayment } from "@/lib/orders/balance-actions";
import { customerKeys } from "@/hooks/use-customers";
import { cn } from "@/lib/utils/cn";

/**
 * The till's transaction history, as a full screen rather than a dialog:
 * a phone gets the whole height for the list, and the system back gesture
 * returns to the till instead of leaving it.
 *
 * Tap a sale to see it in full (items, payments, who served whom, refunds
 * and cancellations with their reasons), then share or print the receipt,
 * refund it if the person serving may, or collect what's still owing. The
 * Owing chip lists every part-paid sale at the branch, however old. Sales are grouped by day under sticky headings, with a
 * running total for each day.
 *
 * The list is today and yesterday only. Older sales have their own paged
 * screen (older-transactions-screen.tsx), and a search still looks through
 * everything, so an old receipt is never more than a few letters away.
 */

type StatusFilter = "all" | "owing" | "completed" | "refunded" | "voided";

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "owing", label: "Owing" },
  { value: "completed", label: "Completed" },
  { value: "refunded", label: "Refunded" },
  { value: "voided", label: "Voided" },
];

const STATUS_STYLE: Record<string, string> = {
  completed: "bg-success-subtle text-success",
  refunded: "bg-warning-subtle text-warning",
  voided: "bg-danger-subtle text-destructive",
};

const PAGE = 40;

const money = (n: number) =>
  `GH₵ ${n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function dayLabel(d: Date): string {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GH", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
  });
}

export function TransactionsScreen() {
  const router = useRouter();
  const activeCashier = usePosSessionStore((s) => s.activeCashier);
  const branch = useAuthStore((s) => s.currentBranch);
  const { data: customRoles } = useRoles();

  // The cashier lives in memory only. A reload lands here with nobody
  // punched in, so send them back to the till's PIN pad.
  useEffect(() => {
    if (!activeCashier) router.replace("/terminal");
  }, [activeCashier, router]);

  const canRefund = activeCashier
    ? canRoleRefund(activeCashier.role, customRoles ?? null)
    : false;

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  const supabase = useSupabase();

  // useOrders filters the loaded sales in the browser as you type, and looks
  // further back on the server once typing pauses — so a sale older than
  // the newest 200 can still be found. Status is filtered here so the chip
  // counts describe the search results.
  const deferredSearch = useDeferredValue(search);
  const searching = deferredSearch.trim().length > 0;
  const {
    data: orders,
    isLoading,
    error,
    isSearchingOlder,
  } = useOrders(
    {
      branch_id: branch?.id,
      search: deferredSearch,
      // Searching looks through all history; browsing is the last two days.
      ...(searching ? {} : { date_from: startOfYesterday() }),
    },
    // Two days must never be cut short: anything past the limit would be in
    // neither this list nor the older one.
    searching ? undefined : { limit: 1000 }
  );
  const { data: owingOrders } = useOwingOrders(branch?.id);

  const matching = useMemo(() => orders ?? [], [orders]);

  // Owing comes from its own query, so a debt from months ago still shows.
  const matchingOwing = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const all = owingOrders ?? [];
    if (!q) return all;
    return all.filter((o) =>
      [o.id.slice(0, 8), o.customers?.name, o.customers?.phone, ...(o.order_items ?? []).map((i) => i.product_name)]
        .some((v) => v?.toLowerCase().includes(q))
    );
  }, [owingOrders, deferredSearch]);

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = {
      all: matching.length,
      owing: matchingOwing.length,
      completed: 0,
      refunded: 0,
      voided: 0,
    };
    for (const o of matching) {
      if (o.status in c) c[o.status as StatusFilter] += 1;
    }
    return c;
  }, [matching, matchingOwing]);

  const visible = useMemo(
    () =>
      status === "all"
        ? matching
        : status === "owing"
          ? matchingOwing
          : matching.filter((o) => o.status === status),
    [matching, matchingOwing, status]
  );

  const groups = useMemo(() => {
    const out: { label: string; total: number; rows: OrderListRow[] }[] = [];
    for (const o of visible.slice(0, limit)) {
      const label = dayLabel(new Date(o.created_at));
      let g = out[out.length - 1];
      if (!g || g.label !== label) {
        g = { label, total: 0, rows: [] };
        out.push(g);
      }
      g.rows.push(o);
      if (o.status === "completed") g.total += Number(o.total_amount);
    }
    return out;
  }, [visible, limit]);

  if (!activeCashier) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Header */}
      <header className="shrink-0 border-b border-border bg-background">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-2 pt-2 sm:px-4 sm:pt-3">
          <Link
            href="/terminal"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-muted"
            aria-label="Back to the till"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold tracking-tight">Transactions</h1>
            <p className="truncate text-xs text-muted-foreground">
              {branch?.name ?? "This branch"} ·{" "}
              {canRefund
                ? "Tap a sale to see it, share its receipt or refund"
                : "Tap a sale to see it or share its receipt"}
            </p>
          </div>
          <Link
            href="/terminal/transactions/older"
            aria-label="Older sales"
            className="flex h-10 shrink-0 items-center gap-2 rounded-full border border-border px-3 text-sm font-medium transition-colors hover:bg-muted"
          >
            <History className="h-4 w-4" />
            <span className="hidden sm:inline">Older sales</span>
          </Link>
          {/* The cashier's own sales, as a daily report. */}
          <ExportReportButton
            label="My report"
            what="daily"
            periods={cashierPeriods()}
            defaultPeriod="today"
            allowCustomDay
            periodHint="The report covers your own sales for"
            generatedBy={`${activeCashier.first_name} ${activeCashier.last_name}`.trim()}
            build={async (period) => {
              const from = period?.from ?? new Date().toISOString().slice(0, 10);
              const to = period?.to ?? from;
              const [{ orders: rows }, extras] = await Promise.all([
                fetchReportOrders(supabase, {
                  cashier_id: activeCashier.user_id,
                  ...(branch?.id ? { branch_id: branch.id } : {}),
                  date_from: from,
                  date_to: to,
                }),
                fetchCashierExtras(supabase, activeCashier.user_id, from, to),
              ]);
              if (!rows.length && !extras.balances.length) return null;
              const name = `${activeCashier.first_name} ${activeCashier.last_name}`.trim();
              return {
                doc: cashierReportDocument(buildSalesReport(rows), {
                  ...extras,
                  cashierName: name,
                  multiDay: from !== to,
                }),
                period: rangeLabel(from, to),
                from,
                to,
                summary: `${rows.length.toLocaleString()} of your sales included.`,
              };
            }}
          />
        </div>

        <div className="mx-auto w-full max-w-3xl space-y-3 px-4 pb-3 pt-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(PAGE);
              }}
              placeholder="Search sales, items or customers"
              className="sp-pill-field h-12 w-full rounded-full border border-border bg-muted pl-11 pr-11 text-base outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:bg-background sm:text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {search && isSearchingOlder && (
              <Loader2
                className="absolute right-11 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground"
                aria-label="Searching older sales"
              />
            )}
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Status chips with counts. */}
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-thin">
            {FILTERS.map((f) => {
              const on = status === f.value;
              return (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => {
                    setStatus(f.value);
                    setLimit(PAGE);
                  }}
                  aria-pressed={on}
                  className={cn(
                    "flex h-9 shrink-0 items-center gap-2 rounded-full border pl-4 pr-1.5 text-sm font-medium transition-colors",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  )}
                >
                  {f.label}
                  <span
                    className={cn(
                      "flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums",
                      on ? "bg-primary-foreground/20" : "bg-muted text-foreground"
                    )}
                  >
                    {counts[f.value]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* List */}
      <main className="min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)] scrollbar-thin">
        <div className="mx-auto w-full max-w-3xl">
          {isLoading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <p className="px-6 py-20 text-center text-sm text-destructive">
              Couldn&apos;t load transactions. {error.message}
            </p>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-20 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
                <Receipt className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="font-semibold">
                {search || status !== "all" ? "No matching sales" : "No sales today or yesterday"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {search || status !== "all"
                  ? "Try a different search or filter."
                  : "New sales at this branch will appear here."}
              </p>
              <OlderSalesLink />
            </div>
          ) : (
            <>
              {groups.map((g) => (
                <section key={g.label}>
                  <div className="sticky top-0 z-10 flex items-baseline justify-between bg-background px-4 pb-2 pt-4">
                    <h2 className="text-sm font-semibold">
                      {g.label}
                      <span className="ml-1.5 font-normal text-muted-foreground">({g.rows.length})</span>
                    </h2>
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                      {money(g.total)}
                    </span>
                  </div>
                  <ul className="px-2">
                    {g.rows.map((o) => (
                      <TransactionRow key={o.id} order={o} onOpen={() => setOpenId(o.id)} />
                    ))}
                  </ul>
                </section>
              ))}
              {visible.length > limit && (
                <div className="flex justify-center px-4 py-6">
                  <button
                    type="button"
                    onClick={() => setLimit((l) => l + PAGE)}
                    className="h-11 rounded-full border border-border px-6 text-sm font-medium transition-colors hover:bg-muted"
                  >
                    Show more ({visible.length - limit} left)
                  </button>
                </div>
              )}
              {/* Says where the rest went. Not while searching or on Owing,
                  which already reach back further than two days. */}
              {!searching && status !== "owing" && (
                <div className="flex flex-col items-center px-4 pb-8 pt-4 text-center text-xs text-muted-foreground">
                  Showing today and yesterday
                  <OlderSalesLink />
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <TransactionSheets openId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

function OlderSalesLink() {
  return (
    <Link
      href="/terminal/transactions/older"
      className="mt-2 flex items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline"
    >
      See older sales
      <ChevronRight className="h-4 w-4" />
    </Link>
  );
}

/**
 * Everything that opens from a tapped sale: its details, and sharing, collecting
 * and refunding from there. Shared by the recent and older lists.
 */
export function TransactionSheets({
  openId,
  onClose,
}: {
  openId: string | null;
  onClose: () => void;
}) {
  const activeCashier = usePosSessionStore((s) => s.activeCashier);
  const branch = useAuthStore((s) => s.currentBranch);
  const orgName = useAuthStore((s) => s.organisation?.name ?? "StorePilot");
  const orgSettings = useAuthStore((s) => s.organisation?.settings);
  const { data: customRoles } = useRoles();
  const queryClient = useQueryClient();
  const [refundOpen, setRefundOpen] = useState(false);
  const [collectOpen, setCollectOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const { data: openOrder } = useOrder(openId ?? "");

  if (!activeCashier) return null;

  const canRefund = canRoleRefund(activeCashier.role, customRoles ?? null);
  const openOwing =
    openOrder?.status === "completed" ? Number(openOrder.balance_due ?? 0) : 0;

  return (
    <>
      {openId && openOrder && (
        <TransactionDetailSheet
          open={!!openId && !refundOpen && !collectOpen && !shareOpen}
          onOpenChange={(o) => !o && onClose()}
          order={openOrder}
          businessName={orgName}
          branchName={branch?.name}
          onShare={() => setShareOpen(true)}
          onCollect={openOwing > 0.005 ? () => setCollectOpen(true) : undefined}
          onRefund={
            canRefund && openOrder.status === "completed" && openOwing <= 0.005
              ? () => setRefundOpen(true)
              : undefined
          }
        />
      )}

      {/* The same Send receipt dialog the till shows after a sale. Closing
          it returns to the sale. */}
      {openId && openOrder && (
        <SendReceiptDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          payload={receiptFromOrder(openOrder, {
            businessName: orgName,
            branchName: branch?.name,
            header: orgSettings?.receipt_header,
            footer: orgSettings?.receipt_footer,
          })}
        />
      )}

      {openId && openOrder && openOwing > 0.005 && (
        <PaymentDialog
          open={collectOpen}
          onOpenChange={setCollectOpen}
          purpose="balance"
          balance="allowed"
          totalAmount={openOwing}
          currency="GH₵"
          enabledMethods={orgSettings?.payment_methods_enabled ?? ["cash"]}
          customerName={openOrder.customers?.name ?? null}
          requireCustomerForCredit={orgSettings?.require_customer_for_credit ?? true}
          onConfirm={async (payments) => {
            const res = await recordBalancePayment({
              order_id: openOrder.id,
              cashier_id: activeCashier.user_id,
              payments,
            });
            if (!res.ok) throw new Error(res.error);
            void queryClient.invalidateQueries({ queryKey: orderKeys.all });
            void queryClient.invalidateQueries({ queryKey: customerKeys.all });
            return null;
          }}
        />
      )}

      {canRefund && openId && openOrder && (
        <RefundDialog
          open={refundOpen}
          onOpenChange={(o) => {
            setRefundOpen(o);
            if (!o) onClose();
          }}
          orderId={openId}
          items={openOrder.order_items}
        />
      )}
    </>
  );
}

export function TransactionRow({ order, onOpen }: { order: OrderListRow; onOpen: () => void }) {
  const time = new Date(order.created_at).toLocaleTimeString("en-GH", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const items = order.order_items ?? [];
  const what =
    items.length === 0
      ? "No items"
      : items.length === 1
      ? items[0].product_name
      : `${items[0].product_name} + ${items.length - 1} more`;
  const who = [order.customers?.name, order.profiles?.first_name].filter(Boolean).join(" · ");

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left transition-colors hover:bg-accent active:bg-accent"
      >
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-full",
            order.status === "completed" ? "bg-accent text-brand-text" : "bg-muted text-muted-foreground"
          )}
        >
          <Receipt className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate text-sm font-semibold">{what}</p>
            <p
              className={cn(
                "shrink-0 text-sm font-bold tabular-nums",
                order.status !== "completed" && "text-muted-foreground line-through decoration-1"
              )}
            >
              {money(Number(order.total_amount))}
            </p>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p className="truncate text-xs text-muted-foreground">
              {time} · #{order.id.slice(0, 8).toUpperCase()}
              {who && ` · ${who}`}
            </p>
            {order.status === "completed" && Number(order.balance_due ?? 0) > 0.005 && (
              <span className="shrink-0 rounded-full bg-warning-subtle px-2 py-0.5 text-[10px] font-semibold text-warning">
                Owes {money(Number(order.balance_due))}
              </span>
            )}
            {order.status !== "completed" && (
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize",
                  STATUS_STYLE[order.status] ?? "bg-muted text-muted-foreground"
                )}
              >
                {order.status}
              </span>
            )}
          </div>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
      </button>
    </li>
  );
}

/** Today, yesterday and the last 7 days, in the shop's local dates. */
function cashierPeriods(): PeriodChoice[] {
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const weekAgo = new Date(today);
  weekAgo.setDate(today.getDate() - 6);
  return [
    { key: "today", label: "Today", from: iso(today), to: iso(today) },
    { key: "yesterday", label: "Yesterday", from: iso(yesterday), to: iso(yesterday) },
    { key: "7", label: "Last 7 days", from: iso(weekAgo), to: iso(today) },
  ];
}
