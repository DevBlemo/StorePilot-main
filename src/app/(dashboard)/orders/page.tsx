import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { OrdersPageClient } from "@/components/orders/orders-page-client";
import { OrdersGuard } from "@/components/shared/page-guard";

export const metadata: Metadata = { title: "Sales" };

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requirePermission("view_sales_reports");

  // Drill-through contract: report pages link here with URL params that
  // seed the list's filters. The key-remount makes repeat drill-throughs
  // re-seed client state cleanly.
  const sp = await searchParams;
  const initialFilters = {
    status: sp.status,
    dateFrom: sp.from,
    dateTo: sp.to,
    payment: sp.payment,
    source: sp.source,
  };

  return (
    <OrdersGuard>
      <OrdersPageClient
        key={JSON.stringify(initialFilters)}
        initialFilters={initialFilters}
      />
    </OrdersGuard>
  );
}
