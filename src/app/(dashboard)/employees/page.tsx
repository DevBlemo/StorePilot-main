import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { EmployeeListClient } from "@/components/employees/employee-list-client";
import { EmployeesGuard } from "@/components/shared/page-guard";

export const metadata: Metadata = { title: "Staff" };

export default async function EmployeesPage() {
  await requirePermission("manage_employees");
  return <EmployeesGuard><EmployeeListClient /></EmployeesGuard>;
}
