import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { CustomersPageClient } from "@/components/customers/customers-page-client";
import { CustomersGuard } from "@/components/shared/page-guard";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage() {
  await requirePermission("manage_customers");
  return <CustomersGuard><CustomersPageClient /></CustomersGuard>;
}
