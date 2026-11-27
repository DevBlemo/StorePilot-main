import { requirePermission } from "@/lib/auth/guard";
import { InvoiceFormClient } from "@/components/invoices/invoice-form-client";

export default async function NewInvoicePage() {
  await requirePermission("manage_invoices");
  return <InvoiceFormClient />;
}
