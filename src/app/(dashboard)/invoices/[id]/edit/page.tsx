import { requirePermission } from "@/lib/auth/guard";
import { InvoiceFormClient } from "@/components/invoices/invoice-form-client";

export default async function EditInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("manage_invoices");
  const { id } = await params;
  return <InvoiceFormClient invoiceId={id} />;
}
