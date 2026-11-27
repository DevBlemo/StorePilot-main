import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { EmployeeDetailClient } from "@/components/employees/employee-detail-client";
import { EmployeesGuard } from "@/components/shared/page-guard";

export const metadata: Metadata = { title: "Employee Details" };

interface PageProps { params: Promise<{ id: string }> }

export default async function EmployeeDetailPage({ params }: PageProps) {
  await requirePermission("manage_employees");
  const { id } = await params;
  return <EmployeesGuard><EmployeeDetailClient employeeId={id} /></EmployeesGuard>;
}
