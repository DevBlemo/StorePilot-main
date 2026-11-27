"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, UserCog, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ExpensePermissionRow } from "@/components/employees/expense-permission-row";
import { staffKeys, useStaff } from "@/hooks/use-staff";

/**
 * Organisation → Staff access. One switch per employee for the Expenses
 * module, the same switch as on each employee's own page. Roles that
 * already include Expenses show as on and locked; the owner isn't listed.
 */
export function StaffAccessCard() {
  const queryClient = useQueryClient();
  // Every branch: access belongs to the person, not to a branch.
  const { data: staff, isLoading, error } = useStaff(null);

  const people = (staff ?? [])
    .filter((p) => p.is_active && (p.role ?? "").toLowerCase() !== "owner")
    .sort((a, b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Wallet className="h-4 w-4 text-primary" />
          Expenses access
        </CardTitle>
        <CardDescription>
          Let individual employees record and manage expenses: add, edit, cancel and view expenses, and manage
          categories, budgets and recurring expenses. What they record stays Pending until you or a manager approve
          it, and every change is kept in the activity log with their name. Switching it off takes effect straight
          away.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <p className="text-sm text-destructive">Couldn&apos;t load your staff. {error.message}</p>
        ) : people.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No employees yet. Add them under <Link href="/employees" className="underline">Employees</Link>.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-md border">
            {people.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                <UserCog className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <Link href={`/employees/${p.id}`} className="block truncate text-sm font-medium hover:underline">
                    {`${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.email}
                  </Link>
                  <Badge variant="secondary" className="mt-0.5 capitalize">
                    {p.role}
                  </Badge>
                </div>
                <ExpensePermissionRow
                  compact
                  employeeId={p.id}
                  employeeName={p.first_name || "This employee"}
                  role={p.role}
                  enabled={!!p.can_manage_expenses}
                  onChanged={() => queryClient.invalidateQueries({ queryKey: staffKeys.all })}
                />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
