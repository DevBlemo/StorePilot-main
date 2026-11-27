"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BadgePercent } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useRoles } from "@/hooks/use-roles";
import { usePermissions } from "@/hooks/use-permissions";
import { employeeDetailKeys } from "@/hooks/use-employee-detail";
import {
  PRICE_PERMISSION_GRANTERS,
  resolvePermissions,
  type RoleRow,
} from "@/lib/auth/permissions";
import { setEmployeePricePermissionAction } from "@/lib/employees/actions";
import { toast } from "@/lib/toast";

/**
 * "Can adjust prices" — the owner's per-employee switch for negotiating at
 * the till. A role that already carries `apply_discounts` (manager, admin)
 * shows as on and locked: the grant comes from the role, not from here.
 */
export function PricePermissionRow({
  employeeId,
  employeeName,
  role,
  enabled,
}: {
  employeeId: string;
  employeeName: string;
  role: string;
  enabled: boolean;
}) {
  const queryClient = useQueryClient();
  const { data: customRoles } = useRoles();
  const { roleName } = usePermissions();
  const [pending, setPending] = useState(false);
  // Optimistic, so the switch moves under the finger; reverted on failure.
  const [value, setValue] = useState(enabled);

  const fromRole = resolvePermissions(
    role,
    customRoles as RoleRow[] | undefined
  ).pos.includes("apply_discounts");
  const canGrant = PRICE_PERMISSION_GRANTERS.has(roleName.toLowerCase());

  async function toggle(next: boolean) {
    setValue(next);
    setPending(true);
    const res = await setEmployeePricePermissionAction(employeeId, next);
    setPending(false);
    if (!res.ok) {
      setValue(!next);
      toast.error("Couldn't update price permission", { description: res.error });
      return;
    }
    queryClient.invalidateQueries({ queryKey: employeeDetailKeys.detail(employeeId) });
    toast.success(next ? "Price changes allowed" : "Price changes revoked", {
      description: next
        ? `${employeeName} can now negotiate prices at the till.`
        : `${employeeName} can no longer change prices at the till.`,
    });
  }

  return (
    <div className="flex items-start justify-between gap-3 text-sm">
      <div className="flex min-w-0 gap-2">
        <BadgePercent className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="font-medium text-foreground">Can adjust prices</p>
          <p className="text-xs text-muted-foreground">
            {fromRole
              ? "Included in this employee's role."
              : "Set a negotiated price in the cart. Never below cost."}
          </p>
        </div>
      </div>
      <Switch
        checked={fromRole || value}
        onCheckedChange={toggle}
        disabled={fromRole || !canGrant || pending}
        aria-label="Allow this employee to adjust prices"
      />
    </div>
  );
}
