import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { ExpenseCategoriesClient } from "@/components/expenses/expense-categories-client";

export const metadata: Metadata = { title: "Expense categories" };

export default async function ExpenseCategoriesPage() {
  await requirePermission("manage_expense_budgets");
  return <ExpenseCategoriesClient />;
}
