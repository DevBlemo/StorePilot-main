import { requirePermission } from "@/lib/auth/guard";
import { InventoryValuationReportClient } from "@/components/reports/inventory-valuation-report-client";

export default async function InventoryValuationReportPage() {
  await requirePermission("view_sales_reports");
  return <InventoryValuationReportClient />;
}
