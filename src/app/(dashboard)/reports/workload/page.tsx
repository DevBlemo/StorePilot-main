import { requirePermission } from "@/lib/auth/guard";
import { WorkloadReportClient } from "@/components/reports/workload-report-client";

export default async function WorkloadReportPage() {
  await requirePermission("view_sales_reports");
  return <WorkloadReportClient />;
}
