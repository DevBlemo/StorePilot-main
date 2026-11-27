/**
 * Shared constants + formatters for the expense module. Pure module — safe
 * from both server and client code.
 */

import type {
  BudgetPeriodType,
  ExpenseStatus,
  PaymentMethod,
  RecurringFrequency,
} from "@/types/database";

/** App-wide money format ("GH₵ 1,240.50") — matches the report pages. */
export function formatMoney(amount: number): string {
  return `GH₵ ${amount.toLocaleString("en-GH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Payment methods offered for expenses. store_credit is a customer-facing
 * tender, so it's excluded here; cheque/other exist for expenses only.
 */
export const EXPENSE_PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "mobile_money", label: "Mobile Money" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "card", label: "Card" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  mobile_money: "Mobile Money",
  bank_transfer: "Bank Transfer",
  card: "Card",
  cheque: "Cheque",
  store_credit: "Store Credit",
  other: "Other",
};

export const EXPENSE_STATUS_LABEL: Record<ExpenseStatus, string> = {
  pending: "Awaiting approval",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

export const EXPENSE_STATUS_VARIANT: Record<
  ExpenseStatus,
  "success" | "warning" | "destructive" | "secondary"
> = {
  pending: "warning",
  approved: "success",
  rejected: "destructive",
  cancelled: "secondary",
};

export const FREQUENCY_LABEL: Record<RecurringFrequency, string> = {
  weekly: "Every week",
  monthly: "Every month",
  quarterly: "Every 3 months",
  yearly: "Every year",
};

export const BUDGET_PERIOD_LABEL: Record<BudgetPeriodType, string> = {
  monthly: "per month",
  quarterly: "per quarter",
  yearly: "per year",
};
