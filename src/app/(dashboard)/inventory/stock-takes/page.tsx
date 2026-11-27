import { requirePermission } from "@/lib/auth/guard";
import { requireCapability } from "@/lib/capabilities/enforce";
import { StockTakesPageClient } from "@/components/inventory/stock-takes-page-client";

export default async function StockTakesPage() {
  await requirePermission("bo_manage_items");
  await requireCapability("inventory.stocktake");
  return <StockTakesPageClient />;
}
