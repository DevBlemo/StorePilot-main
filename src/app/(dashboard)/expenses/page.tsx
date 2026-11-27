import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { ExpensesOverviewClient } from "@/components/expenses/expenses-overview-client";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesOverviewPage() {
  await requirePermission("view_expenses");
  return <ExpensesOverviewClient />;
}
