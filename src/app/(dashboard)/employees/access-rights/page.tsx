import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { AccessRightsClient } from "@/components/employees/access-rights-client";
import { EmployeesGuard } from "@/components/shared/page-guard";

export const metadata: Metadata = { title: "Roles and permissions" };

export default async function AccessRightsPage() {
  await requirePermission("manage_employees");
  return <EmployeesGuard><AccessRightsClient /></EmployeesGuard>;
}
