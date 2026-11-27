import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { ProductReportClient } from "@/components/reports/product-report-client";

export const metadata: Metadata = { title: "Items sold" };

export default async function ProductReportPage() {
  await requirePermission("view_sales_reports");
  return <ProductReportClient />;
}
