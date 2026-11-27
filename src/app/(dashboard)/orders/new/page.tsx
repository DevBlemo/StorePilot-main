import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { loadGuardedSession, requirePermission } from "@/lib/auth/guard";
import { ManualSaleForm } from "@/components/sales/manual-sale-form";
import { OrdersGuard } from "@/components/shared/page-guard";

export const metadata: Metadata = { title: "Record a sale" };

/**
 * Manual sale entry.
 *
 * Exists so an org can trade on day one: the till is gated behind a cashier
 * PIN, and a freshly onboarded org has no employees to issue one to. See
 * src/lib/sales/actions.ts for the write path.
 */
export default async function RecordSalePage() {
  await requirePermission("view_sales_reports");

  // Mirrors the action's gate exactly. `accept_payments` is what separates
  // someone who may create a sale from an accountant who may only read one,
  // and the page shouldn't render a form the action will refuse.
  const ctx = await loadGuardedSession();
  if (!ctx.permissions.pos.includes("accept_payments")) {
    redirect("/orders");
  }

  return (
    <OrdersGuard>
      <ManualSaleForm />
    </OrdersGuard>
  );
}
