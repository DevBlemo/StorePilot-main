"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, Receipt } from "lucide-react";
import { useOlderOrders, type OrderListRow } from "@/hooks/use-orders";
import { useAuthStore } from "@/stores/auth-store";
import { usePosSessionStore } from "@/stores/pos-session-store";
import {
  dayLabel,
  TransactionRow,
  TransactionSheets,
} from "@/components/pos/transactions-screen";

/**
 * Sales from before yesterday, a page at a time, so the till's main list can
 * stay on today and yesterday. Its own route, so the back gesture returns to
 * that list. Tapping a sale opens the same details as the main list.
 *
 * Days carry no totals here: a day can run across two pages, and a total of
 * the part on this page would read as the day's takings.
 */

const PAGE_SIZE = 20;

export function OlderTransactionsScreen() {
  const router = useRouter();
  const activeCashier = usePosSessionStore((s) => s.activeCashier);
  const branch = useAuthStore((s) => s.currentBranch);
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const listRef = useRef<HTMLElement>(null);

  // The cashier lives in memory only, as on the main list.
  useEffect(() => {
    if (!activeCashier) router.replace("/terminal");
  }, [activeCashier, router]);

  const { data, isLoading, isPlaceholderData, error } = useOlderOrders(branch?.id, page, PAGE_SIZE);
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Sales can be removed, and midnight moves the window: never strand the
  // cashier on a page past the end. Adjusted during render, not in an effect,
  // so an empty page is never painted first.
  if (!isPlaceholderData && data && page > pages - 1) setPage(pages - 1);

  const groups = useMemo(() => {
    const out: { label: string; rows: OrderListRow[] }[] = [];
    for (const o of data?.rows ?? []) {
      const label = dayLabel(new Date(o.created_at));
      let g = out[out.length - 1];
      if (!g || g.label !== label) {
        g = { label, rows: [] };
        out.push(g);
      }
      g.rows.push(o);
    }
    return out;
  }, [data]);

  function go(next: number) {
    setPage(next);
    listRef.current?.scrollTo({ top: 0 });
  }

  if (!activeCashier) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="shrink-0 border-b border-border bg-background">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-2 py-2 sm:px-4 sm:py-3">
          <Link
            href="/terminal/transactions"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-muted"
            aria-label="Back to transactions"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold tracking-tight">Older sales</h1>
            <p className="truncate text-xs text-muted-foreground">
              {branch?.name ?? "This branch"} · Before yesterday
            </p>
          </div>
        </div>
      </header>

      <main ref={listRef} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        <div className="mx-auto w-full max-w-3xl">
          {isLoading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <p className="px-6 py-20 text-center text-sm text-destructive">
              Couldn&apos;t load older sales. {error.message}
            </p>
          ) : total === 0 ? (
            <div className="flex flex-col items-center px-6 py-20 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
                <Receipt className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="font-semibold">No older sales</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Sales from before yesterday will appear here.
              </p>
            </div>
          ) : (
            <div className={isPlaceholderData ? "opacity-60 transition-opacity" : undefined}>
              {groups.map((g) => (
                <section key={g.label}>
                  <h2 className="sticky top-0 z-10 bg-background px-4 pb-2 pt-4 text-sm font-semibold">
                    {g.label}
                  </h2>
                  <ul className="px-2">
                    {g.rows.map((o) => (
                      <TransactionRow key={o.id} order={o} onOpen={() => setOpenId(o.id)} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </main>

      {pages > 1 && (
        <nav
          aria-label="Pages"
          className="shrink-0 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]"
        >
          <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 px-4 py-2">
            <PageButton disabled={page === 0} onClick={() => go(page - 1)}>
              <ChevronLeft className="h-4 w-4" />
              Previous
            </PageButton>
            <p className="text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">
              Page {page + 1} of {pages}
            </p>
            <PageButton disabled={page >= pages - 1 || isPlaceholderData} onClick={() => go(page + 1)}>
              Next
              <ChevronRight className="h-4 w-4" />
            </PageButton>
          </div>
        </nav>
      )}

      <TransactionSheets openId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

function PageButton({
  disabled,
  onClick,
  children,
}: {
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 items-center gap-1 rounded-full border border-border px-4 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}
