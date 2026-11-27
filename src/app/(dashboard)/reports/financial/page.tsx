import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { FinancialReportClient } from "@/components/reports/financial-report-client";

export const metadata: Metadata = { title: "Profit and loss" };

export default async function FinancialReportPage() {
  await requirePermission("view_sales_reports");
  return <FinancialReportClient />;
}
