import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { PaymentReportClient } from "@/components/reports/payment-report-client";

export const metadata: Metadata = { title: "Payment methods" };

export default async function PaymentReportPage() {
  await requirePermission("view_sales_reports");
  return <PaymentReportClient />;
}
