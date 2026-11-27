import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { BudgetsClient } from "@/components/expenses/budgets-client";

export const metadata: Metadata = { title: "Expense Budgets" };

export default async function ExpenseBudgetsPage() {
  await requirePermission("manage_expense_budgets");
  return <BudgetsClient />;
}
