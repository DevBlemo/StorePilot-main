import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { DiscountsReportClient } from "@/components/reports/discounts-report-client";

export const metadata: Metadata = { title: "Discounts Report" };

export default async function DiscountsReportPage() {
  await requirePermission("view_sales_reports");
  return <DiscountsReportClient />;
}
