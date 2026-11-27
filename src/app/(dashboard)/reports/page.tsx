import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { ReportsPageClient } from "@/components/reports/reports-page-client";
import { ReportsGuard } from "@/components/shared/page-guard";

export const metadata: Metadata = { title: "Sales report" };

export default async function ReportsPage() {
  await requirePermission("view_sales_reports");
  return <ReportsGuard><ReportsPageClient /></ReportsGuard>;
}
