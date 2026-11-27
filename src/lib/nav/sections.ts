import type { CapabilityKey } from "@/lib/capabilities/keys";

/**
 * The back office's whole navigation, in one place.
 *
 * The sidebar shows one flat row per section — no dropdowns. A section's
 * pages appear as a tab strip at the top of the section instead
 * (SectionTabs). Everyday pages are `primary`; the rest sit under "More"
 * so they stay one click away without crowding the screen.
 *
 * Moving a page between sections only changes where it's linked from:
 * routes, page guards and server permission checks are untouched.
 */

export type NavTab = {
  label: string;
  href: string;
  /** Back-office permission. Omitted = the section's permission. */
  permission?: string;
  /** Plan capability required. Omitted = always on the plan. */
  capability?: CapabilityKey;
  /** Shown as a tab; otherwise listed under "More". */
  primary?: boolean;
  /** Only meaningful with two or more branches. */
  multiBranch?: boolean;
};

export type NavSection = {
  key: string;
  label: string;
  /** Default permission for the section's tabs. null = everyone. */
  permission: string | null;
  /** Hidden when the subscription is locked. */
  lockable: boolean;
  /** Divider above this section in the sidebar. */
  groupStart?: boolean;
  tabs: NavTab[];
  /** Other path prefixes that belong to this section (detail pages etc.). */
  match?: string[];
};

export const NAV_SECTIONS: NavSection[] = [
  {
    key: "home",
    label: "Home",
    permission: null,
    lockable: false,
    tabs: [{ label: "Home", href: "/overview", primary: true }],
  },
  {
    key: "sales",
    label: "Sales",
    permission: "view_sales_reports",
    lockable: true,
    tabs: [
      { label: "Sales", href: "/orders", primary: true },
      { label: "Invoices", href: "/invoices", permission: "manage_invoices", primary: true },
      { label: "Shifts", href: "/shifts", primary: true },
    ],
  },
  {
    key: "products",
    label: "Products",
    permission: "bo_manage_items",
    lockable: true,
    tabs: [
      { label: "Products", href: "/products", primary: true },
      { label: "Stock", href: "/inventory", primary: true },
      { label: "Stock counts", href: "/inventory/stock-takes", capability: "inventory.stocktake", primary: true },
      { label: "Purchase orders", href: "/inventory/purchase-orders", capability: "inventory.purchase_orders", primary: true },
      { label: "Suppliers", href: "/inventory/suppliers" },
      { label: "Categories", href: "/products/categories" },
      { label: "Stock history", href: "/inventory/history" },
      { label: "Transfers", href: "/inventory/transfers", capability: "inventory.branch_transfers", multiBranch: true },
      { label: "Production", href: "/inventory/production", capability: "production.bom" },
      {
        label: "Stock value",
        href: "/reports/inventory-valuation",
        permission: "view_sales_reports",
        capability: "inventory.valuation_heatmap",
      },
    ],
  },
  {
    key: "customers",
    label: "Customers",
    permission: "manage_customers",
    lockable: true,
    tabs: [{ label: "Customers", href: "/customers", primary: true }],
  },
  {
    key: "expenses",
    label: "Expenses",
    permission: "view_expenses",
    lockable: true,
    tabs: [
      { label: "Overview", href: "/expenses", primary: true },
      { label: "All expenses", href: "/expenses/list", primary: true },
      { label: "Approvals", href: "/expenses/approvals", permission: "approve_expenses", primary: true },
      { label: "Budgets", href: "/expenses/budgets", permission: "manage_expense_budgets" },
      { label: "Recurring", href: "/expenses/recurring", permission: "manage_expenses" },
      { label: "Categories", href: "/expenses/categories", permission: "manage_expense_budgets" },
    ],
  },
  {
    key: "reports",
    label: "Reports",
    permission: "view_sales_reports",
    lockable: true,
    groupStart: true,
    tabs: [
      { label: "Sales", href: "/reports", primary: true },
      { label: "Profit", href: "/reports/financial", primary: true },
      { label: "Product profit", href: "/reports/profitability", primary: true },
      { label: "Stock movement", href: "/reports/stock-movement", primary: true },
      { label: "Staff", href: "/reports/staff", primary: true },
      { label: "Items sold", href: "/reports/products" },
      { label: "Sales by category", href: "/reports/categories" },
      { label: "Payment methods", href: "/reports/payments" },
      { label: "Discounts", href: "/reports/discounts" },
      { label: "Taxes", href: "/reports/taxes" },
      { label: "Busiest hours", href: "/reports/workload" },
    ],
  },
  {
    key: "staff",
    label: "Staff",
    permission: "manage_employees",
    lockable: true,
    tabs: [
      { label: "Staff", href: "/employees", primary: true },
      { label: "Time clock", href: "/employees/time-clock", primary: true },
      { label: "Roles & permissions", href: "/employees/access-rights", primary: true },
    ],
  },
  {
    key: "settings",
    label: "Settings",
    permission: "manage_features",
    lockable: false,
    tabs: [{ label: "Settings", href: "/settings", primary: true }],
    // The user menu's Profile is open to everyone, so it's matched for the
    // highlight only; it isn't a tab that would demand manage_features.
    match: ["/profile", "/organisation"],
  },
];

const under = (path: string, prefix: string) =>
  path === prefix || path.startsWith(prefix + "/");

/**
 * The section a path belongs to: the longest matching tab or match prefix
 * wins, so /reports/inventory-valuation is Products, not Reports.
 */
export function sectionKeyForPath(pathname: string): string | null {
  let best: { key: string; len: number } | null = null;
  for (const s of NAV_SECTIONS) {
    const prefixes = [...s.tabs.map((t) => t.href), ...(s.match ?? [])];
    for (const p of prefixes) {
      if (under(pathname, p) && (!best || p.length > best.len)) {
        best = { key: s.key, len: p.length };
      }
    }
  }
  return best?.key ?? null;
}
