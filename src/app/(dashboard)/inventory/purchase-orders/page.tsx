import { requireFullBackOffice } from "@/lib/auth/guard";
import type { Metadata } from "next";
import { requireCapability } from "@/lib/capabilities/enforce";
import { PurchaseOrdersPageClient } from "@/components/inventory/po-page-client";

export const metadata: Metadata = { title: "Purchase Orders" };

export default async function PurchaseOrdersPage() {
  await requireFullBackOffice();
  await requireCapability("inventory.purchase_orders");
  return <PurchaseOrdersPageClient />;
}
