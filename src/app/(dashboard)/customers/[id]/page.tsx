import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { CustomerDetailClient } from "@/components/customers/customer-detail-client";

export const metadata: Metadata = { title: "Customer Details" };

interface PageProps { params: Promise<{ id: string }> }

export default async function CustomerDetailPage({ params }: PageProps) {
  await requirePermission("manage_customers");
  const { id } = await params;
  return <CustomerDetailClient customerId={id} />;
}
