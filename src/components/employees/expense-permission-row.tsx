"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Wallet } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useRoles } from "@/hooks/use-roles";
import { usePermissions } from "@/hooks/use-permissions";
import { employeeDetailKeys } from "@/hooks/use-employee-detail";
import {
  EXPENSE_PERMISSION_GRANTERS,
  roleHasExpenses,
  type RoleRow,
} from "@/lib/auth/permissions";
import { setEmployeeExpensePermissionAction } from "@/lib/employees/actions";
import { toast } from "@/lib/toast";

/**
 * "Can use Expenses" — the owner's per-employee switch for the Expenses
 * module, built like "Can adjust prices". A role that already includes
 * Expenses (manager, admin, accountant) shows as on and locked.
 *
 * On: record, edit, cancel and view expenses, categories, budgets and
 * recurring expenses. What they record waits for an owner or manager to
 * approve it before it counts in the reports.
 */
export function ExpensePermissionRow({
  employeeId,
  employeeName,
  role,
  enabled,
  compact,
  onChanged,
}: {
  employeeId: string;
  employeeName: string;
  role: string;
  enabled: boolean;
  /** Without the icon and description, for lists. */
  compact?: boolean;
  onChanged?: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: customRoles } = useRoles();
  const { roleName } = usePermissions();
  const [pending, setPending] = useState(false);
  // Optimistic, so the switch moves under the finger; reverted on failure.
  const [value, setValue] = useState(enabled);

  const fromRole = roleHasExpenses(role, customRoles as RoleRow[] | undefined);
  const canGrant = EXPENSE_PERMISSION_GRANTERS.has(roleName.toLowerCase());

  async function toggle(next: boolean) {
    setValue(next);
    setPending(true);
    const res = await setEmployeeExpensePermissionAction(employeeId, next);
    setPending(false);
    if (!res.ok) {
      setValue(!next);
      toast.error("Couldn't update Expenses access", { description: res.error });
      return;
    }
    queryClient.invalidateQueries({ queryKey: employeeDetailKeys.detail(employeeId) });
    onChanged?.();
    toast.success(next ? "Expenses access given" : "Expenses access removed", {
      description: next
        ? `${employeeName} can now record and manage expenses. What they record waits for your approval.`
        : `${employeeName} can no longer open Expenses.`,
    });
  }

  const control = (
    <Switch
      checked={fromRole || value}
      onCheckedChange={toggle}
      disabled={fromRole || !canGrant || pending}
      aria-label={`Allow ${employeeName} to use Expenses`}
    />
  );

  if (compact) return control;

  return (
    <div className="flex items-start justify-between gap-3 text-sm">
      <div className="flex min-w-0 gap-2">
        <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="font-medium text-foreground">Can use Expenses</p>
          <p className="text-xs text-muted-foreground">
            {fromRole
              ? "Included in this employee's role."
              : "Record, edit and view expenses and categories. Needs your approval to count."}
          </p>
        </div>
      </div>
      {control}
    </div>
  );
}
