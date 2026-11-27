import { requirePermission } from "@/lib/auth/guard";
import { StockTakeDetailClient } from "@/components/inventory/stock-take-detail-client";

export default async function StockTakeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("bo_manage_items");
  const { id } = await params;
  return <StockTakeDetailClient stockTakeId={id} />;
}
