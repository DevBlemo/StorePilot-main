import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { RecurringExpensesClient } from "@/components/expenses/recurring-expenses-client";

export const metadata: Metadata = { title: "Recurring expenses" };

export default async function RecurringExpensesPage() {
  await requirePermission("manage_expenses");
  return <RecurringExpensesClient />;
}
