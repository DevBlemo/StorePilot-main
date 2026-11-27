import { requireFullBackOffice } from "@/lib/auth/guard";
import type { Metadata } from "next";
import { SuppliersPageClient } from "@/components/inventory/suppliers-page-client";

export const metadata: Metadata = { title: "Suppliers" };

export default async function SuppliersPage() {
  await requireFullBackOffice();
  return <SuppliersPageClient />;
}
