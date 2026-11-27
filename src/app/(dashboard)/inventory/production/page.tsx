import { requirePermission } from "@/lib/auth/guard";
import { requireCapability } from "@/lib/capabilities/enforce";
import { ProductionPageClient } from "@/components/inventory/production-page-client";

export default async function ProductionPage() {
  await requirePermission("bo_manage_items");
  await requireCapability("production.bom");
  return <ProductionPageClient />;
}
