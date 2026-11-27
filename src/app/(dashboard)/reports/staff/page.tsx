import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { StaffReportClient } from "@/components/reports/staff-report-client";

export const metadata: Metadata = { title: "Staff Performance Report" };

export default async function StaffReportPage() {
  await requirePermission("view_sales_reports");
  return <StaffReportClient />;
}
