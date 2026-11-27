import { requirePermission } from "@/lib/auth/guard";
import { InventoryHistoryClient } from "@/components/inventory/inventory-history-client";

export default async function InventoryHistoryPage() {
  await requirePermission("bo_manage_items");
  return <InventoryHistoryClient />;
}
