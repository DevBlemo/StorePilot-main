import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { TaxesReportClient } from "@/components/reports/taxes-report-client";

export const metadata: Metadata = { title: "Taxes Report" };

export default async function TaxesReportPage() {
  await requirePermission("view_sales_reports");
  return <TaxesReportClient />;
}
