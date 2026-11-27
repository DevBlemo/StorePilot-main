import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { ExpenseApprovalsClient } from "@/components/expenses/expense-approvals-client";

export const metadata: Metadata = { title: "Expense Approvals" };

export default async function ExpenseApprovalsPage() {
  await requirePermission("approve_expenses");
  return <ExpenseApprovalsClient />;
}
