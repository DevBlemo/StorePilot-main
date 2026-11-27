import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { ProfitabilityReportClient } from "@/components/reports/profitability-report-client";

export const metadata: Metadata = { title: "Product profit" };

export default async function ProfitabilityReportPage() {
  await requirePermission("view_sales_reports");
  return <ProfitabilityReportClient />;
}
