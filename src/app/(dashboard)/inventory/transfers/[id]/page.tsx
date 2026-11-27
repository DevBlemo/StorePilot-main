import { requirePermission } from "@/lib/auth/guard";
import { TransferDetailClient } from "@/components/inventory/transfer-detail-client";

export default async function TransferDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("bo_manage_items");
  const { id } = await params;
  return <TransferDetailClient transferId={id} />;
}
