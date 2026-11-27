import { requireCapability } from "@/lib/capabilities/enforce";
import { InvoiceTemplateClient } from "@/components/settings/invoice-template-client";

export default async function InvoiceTemplateSettingsPage() {
  await requireCapability("invoicing.custom_template");
  return <InvoiceTemplateClient />;
}
