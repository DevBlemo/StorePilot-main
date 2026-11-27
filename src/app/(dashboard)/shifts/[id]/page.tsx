import { requirePermission } from "@/lib/auth/guard";
import { ShiftDetailClient } from "@/components/shifts/shift-detail-client";

export default async function ShiftDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("view_sales_reports");
  const { id } = await params;
  return <ShiftDetailClient shiftId={id} />;
}
