import { requirePermission } from "@/lib/auth/guard";
import { requireCapability } from "@/lib/capabilities/enforce";
import { TransfersPageClient } from "@/components/inventory/transfers-page-client";

export default async function TransfersPage() {
  await requirePermission("bo_manage_items");
  await requireCapability("inventory.branch_transfers");
  return <TransfersPageClient />;
}
