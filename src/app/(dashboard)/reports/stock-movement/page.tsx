import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { ReportsGuard } from "@/components/shared/page-guard";
import { StockMovementClient } from "@/components/reports/stock-movement/stock-movement-client";

export const metadata: Metadata = { title: "Stock movement" };

export default async function StockMovementPage() {
  await requirePermission("view_sales_reports");
  return (
    <ReportsGuard>
      <StockMovementClient />
    </ReportsGuard>
  );
}
