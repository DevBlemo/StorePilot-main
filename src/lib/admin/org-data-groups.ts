/**
 * Data groups an admin can clear for one tenant, and the shapes the RPCs
 * return.
 *
 * Deliberately NOT in org-data-actions.ts. That file carries "use server",
 * and such a module may only export async functions — a plain const there
 * compiles and builds cleanly, then throws at module evaluation the first
 * time the page is requested. Constants and types live here; the actions file
 * holds nothing but the two calls.
 *
 * The labels are the operator's view of groups whose real definition is in
 * SQL (org_data_group_tables). Keep the two in step: this list decides what
 * can be ticked, that function decides what actually goes.
 */

export const ORG_DATA_GROUPS = [
  {
    id: "sales",
    label: "Sales & transactions",
    detail: "Orders, line items, payments and refunds",
  },
  {
    id: "catalogue",
    label: "Products & categories",
    detail: "Products, pack sizes, variants, categories, promotions",
  },
  {
    id: "stock",
    label: "Stock & movements",
    detail:
      "Inventory levels, adjustments, stock takes, transfers, purchase orders, production, alerts",
  },
  { id: "customers", label: "Customers", detail: "Customers and loyalty history" },
  { id: "suppliers", label: "Suppliers", detail: "Supplier records" },
  {
    id: "finance",
    label: "Invoices & expenses",
    detail: "Invoices, expenses, budgets, recurring expenses, custom expense categories",
  },
  {
    id: "staff_activity",
    label: "Shifts & time clock",
    detail: "Shifts, cash movements, clock-ins. Staff logins are never removed",
  },
] as const;

export type OrgDataGroup = (typeof ORG_DATA_GROUPS)[number]["id"];

export type OrgDataPreview = {
  org_id: string;
  org_name: string;
  requested_groups: string[];
  /** What will actually run, after implied groups are folded in. */
  effective_groups: string[];
  /** Groups the selection pulled in on its own. Surfaced, never silent. */
  added_groups: string[];
  counts: Record<string, number>;
  total_rows: number;
};

export type OrgDataWipeResult = {
  ok: true;
  org_id: string;
  org_name: string;
  effective_groups: string[];
  removed: Record<string, number>;
  total_rows: number;
};
