import { requirePermission } from "@/lib/auth/guard";
import { ShiftsPageClient } from "@/components/shifts/shifts-page-client";

export default async function ShiftsPage() {
  await requirePermission("view_sales_reports");
  return <ShiftsPageClient />;
}
