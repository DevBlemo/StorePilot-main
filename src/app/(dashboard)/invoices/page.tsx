import { requirePermission } from "@/lib/auth/guard";
import { InvoicesPageClient } from "@/components/invoices/invoices-page-client";

export default async function InvoicesPage() {
  await requirePermission("manage_invoices");
  return <InvoicesPageClient />;
}
