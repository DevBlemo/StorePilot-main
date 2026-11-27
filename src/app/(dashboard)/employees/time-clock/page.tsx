import { requirePermission } from "@/lib/auth/guard";
import { TimeClockClient } from "@/components/employees/time-clock-client";

export default async function TimeClockPage() {
  await requirePermission("manage_employees");
  return <TimeClockClient />;
}
