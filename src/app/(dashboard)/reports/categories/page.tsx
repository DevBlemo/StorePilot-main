import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { CategoryReportClient } from "@/components/reports/category-report-client";

export const metadata: Metadata = { title: "Sales by Category" };

export default async function CategoryReportPage() {
  await requirePermission("view_sales_reports");
  return <CategoryReportClient />;
}
