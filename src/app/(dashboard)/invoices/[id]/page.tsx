import { requirePermission } from "@/lib/auth/guard";
import { InvoiceDetailClient } from "@/components/invoices/invoice-detail-client";

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("manage_invoices");
  const { id } = await params;
  return <InvoiceDetailClient invoiceId={id} />;
}
