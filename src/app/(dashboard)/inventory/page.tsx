import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { InventoryPageClient } from "@/components/inventory/inventory-page-client";
import { InventoryGuard } from "@/components/shared/page-guard";

export const metadata: Metadata = { title: "Stock" };

export default async function InventoryPage() {
  await requirePermission("bo_manage_items");
  return <InventoryGuard><InventoryPageClient /></InventoryGuard>;
}
