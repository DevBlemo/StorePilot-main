import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { ExpensesPageClient } from "@/components/expenses/expenses-page-client";

export const metadata: Metadata = { title: "All Expenses" };

export default async function AllExpensesPage() {
  await requirePermission("view_expenses");
  return <ExpensesPageClient />;
}
