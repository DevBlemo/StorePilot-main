import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { ProductsPageClient } from "@/components/products/products-page-client";
import { ProductsGuard } from "@/components/shared/page-guard";

export const metadata: Metadata = { title: "Products" };

export default async function ProductsPage() {
  await requirePermission("bo_manage_items");
  return <ProductsGuard><ProductsPageClient /></ProductsGuard>;
}
