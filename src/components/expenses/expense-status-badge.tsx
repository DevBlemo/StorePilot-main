"use client";

import { Badge } from "@/components/ui/badge";
import {
  EXPENSE_STATUS_LABEL,
  EXPENSE_STATUS_VARIANT,
} from "@/lib/expenses/shared";
import type { ExpenseStatus } from "@/types/database";

export function ExpenseStatusBadge({ status }: { status: ExpenseStatus }) {
  return (
    <Badge variant={EXPENSE_STATUS_VARIANT[status] ?? "secondary"}>
      {EXPENSE_STATUS_LABEL[status] ?? status}
    </Badge>
  );
}
