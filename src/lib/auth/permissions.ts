/**
 * Role permissions — single source of truth, usable from both server and
 * client code. Mirrors the JSON stored in custom_roles.permissions and
 * provides the built-in fallbacks for roles that aren't seeded into the
 * custom_roles table (e.g. "accountant" — present as a user_role enum
 * value but not in the seed).
 *
 * Pure module — no React, no "use client". Safe to import from server
 * components, server actions, and client hooks alike.
 */

export type RolePermissions = {
  pos_enabled: boolean;
  back_office_enabled: boolean;
  pos: string[];
  back_office: string[];
  /**
   * Set when the back office is open ONLY because of an individual grant
   * (e.g. a cashier the owner let into Expenses). Such a person sees that
   * module and nothing else: no Home dashboard, no other section.
   */
  grant_only?: boolean;
};

/** Minimal shape of a row read from custom_roles. */
export type RoleRow = {
  name: string;
  permissions: RolePermissions;
};

/** Built-in roles allowed to mutate org-wide resources (branches, org settings). */
export const ORG_ADMIN_ROLES = new Set([
  "owner",
  "admin",
  "administrator",
  "manager",
  "super_admin",
]);

/**
 * Defaults applied when a role isn't found in custom_roles. Matches the seed
 * in 00012_owner_role_foundation.sql for the four built-in custom roles, and
 * adds explicit entries for super_admin (synonym for admin) and accountant
 * (a user_role enum value not present in the custom_roles seed).
 */
export const BUILT_IN_DEFAULTS: Record<string, RolePermissions> = {
  owner: {
    pos_enabled: true,
    back_office_enabled: true,
    pos: [
      "accept_payments", "apply_discounts", "change_taxes", "open_cash_drawer",
      "view_receipts", "perform_refunds", "reprint_receipts", "manage_items",
      "view_cost", "change_settings",
    ],
    back_office: [
      "view_sales_reports", "cancel_receipts", "bo_manage_items", "bo_view_cost",
      "manage_employees", "manage_customers", "manage_features", "manage_billing",
      "manage_payment_types", "manage_loyalty", "manage_taxes", "manage_pos_devices",
      "manage_invoices",
      "view_expenses", "manage_expenses", "approve_expenses", "manage_expense_budgets",
    ],
  },
  super_admin: {
    pos_enabled: true,
    back_office_enabled: true,
    pos: [
      "accept_payments", "apply_discounts", "change_taxes", "open_cash_drawer",
      "view_receipts", "perform_refunds", "reprint_receipts", "manage_items",
      "view_cost", "change_settings",
    ],
    back_office: [
      "view_sales_reports", "cancel_receipts", "bo_manage_items", "bo_view_cost",
      "manage_employees", "manage_customers", "manage_features", "manage_billing",
      "manage_payment_types", "manage_loyalty", "manage_taxes", "manage_pos_devices",
      "manage_invoices",
      "view_expenses", "manage_expenses", "approve_expenses", "manage_expense_budgets",
    ],
  },
  admin: {
    pos_enabled: true,
    back_office_enabled: true,
    pos: [
      "accept_payments", "apply_discounts", "change_taxes", "open_cash_drawer",
      "view_receipts", "perform_refunds", "reprint_receipts", "manage_items",
      "view_cost", "change_settings",
    ],
    back_office: [
      "view_sales_reports", "cancel_receipts", "bo_manage_items", "bo_view_cost",
      "manage_employees", "manage_customers", "manage_features",
      "manage_payment_types", "manage_loyalty", "manage_taxes", "manage_pos_devices",
      "manage_invoices",
      "view_expenses", "manage_expenses", "approve_expenses", "manage_expense_budgets",
    ],
  },
  manager: {
    pos_enabled: true,
    back_office_enabled: true,
    pos: [
      "accept_payments", "apply_discounts", "change_taxes", "open_cash_drawer",
      "view_receipts", "perform_refunds", "reprint_receipts", "manage_items",
      "view_cost", "change_settings",
    ],
    back_office: [
      "view_sales_reports", "cancel_receipts", "bo_manage_items", "bo_view_cost",
      "manage_employees", "manage_invoices",
      "view_expenses", "manage_expenses", "approve_expenses",
    ],
  },
  cashier: {
    pos_enabled: true,
    back_office_enabled: false,
    pos: ["accept_payments"],
    back_office: [],
  },
  accountant: {
    pos_enabled: false,
    back_office_enabled: true,
    pos: [],
    back_office: [
      "view_sales_reports", "bo_view_cost", "manage_invoices",
      "view_expenses", "manage_expenses", "approve_expenses", "manage_expense_budgets",
    ],
  },
};

const NO_ACCESS: RolePermissions = {
  pos_enabled: false,
  back_office_enabled: false,
  pos: [],
  back_office: [],
};

/**
 * Resolve a role name to its permissions. Looks at custom_roles first
 * (admins can override any role's perms there), then falls back to the
 * built-in defaults, then to no-access.
 */
export function resolvePermissions(
  roleName: string | null | undefined,
  customRoles: RoleRow[] | null | undefined
): RolePermissions {
  if (!roleName) return NO_ACCESS;

  if (customRoles) {
    const match = customRoles.find(
      (r) => r.name.toLowerCase() === roleName.toLowerCase()
    );
    if (match) return match.permissions;
  }

  const lc = roleName.toLowerCase();
  if (lc in BUILT_IN_DEFAULTS) return BUILT_IN_DEFAULTS[lc];

  return NO_ACCESS;
}

/** Convenience: does this role get to see anything in the back office at all? */
export function hasBackOfficeAccess(
  roleName: string | null | undefined,
  customRoles: RoleRow[] | null | undefined
): boolean {
  return resolvePermissions(roleName, customRoles).back_office_enabled;
}

/**
 * Can this role process refunds? The cashier role never can, whatever
 * custom_roles grants it. Every other role needs `perform_refunds` (till) or
 * `cancel_receipts` (back office). Shared by the UI and by the server guard
 * (assertCanRefund), which also enforces it, as does migration 00087.
 */
export function canRoleRefund(
  roleName: string | null | undefined,
  customRoles: RoleRow[] | null | undefined
): boolean {
  if ((roleName ?? "").toLowerCase() === "cashier") return false;
  const p = resolvePermissions(roleName, customRoles);
  return p.pos.includes("perform_refunds") || p.back_office.includes("cancel_receipts");
}

/**
 * Can this person change a price in the cart? Either their role carries
 * `apply_discounts` (owner/admin/manager by default), or the owner switched it
 * on for them individually (profiles.can_apply_discounts) — which is how a
 * single cashier is trusted to negotiate without opening it to every cashier.
 *
 * Shared by the till, by processCheckout, and mirrored by the database
 * trigger in migration 00088.
 */
export function canAdjustPrices(
  roleName: string | null | undefined,
  customRoles: RoleRow[] | null | undefined,
  individualGrant: boolean | null | undefined
): boolean {
  if (individualGrant) return true;
  return resolvePermissions(roleName, customRoles).pos.includes("apply_discounts");
}

/**
 * May this person set a price below the product's cost? Only roles allowed to
 * see cost (`view_cost`, managers by default) — a cashier negotiating at the
 * counter is held to cost as the floor, and is never told what it is.
 */
export function canSellBelowCost(
  roleName: string | null | undefined,
  customRoles: RoleRow[] | null | undefined
): boolean {
  return resolvePermissions(roleName, customRoles).pos.includes("view_cost");
}

/** Roles that may grant or revoke an individual employee's price permission. */
export const PRICE_PERMISSION_GRANTERS = new Set([
  "owner",
  "admin",
  "administrator",
  "super_admin",
]);

/**
 * What the owner's individual "Can use Expenses" switch opens
 * (profiles.can_manage_expenses, migration 00101): record, edit, cancel and
 * view expenses and their history, categories, budgets and recurring
 * expenses. Not approve_expenses: what such a person records waits for an
 * owner or manager to approve it before it counts.
 *
 * Mirrored by has_bo_permission() in the database, which every expense RLS
 * policy calls.
 */
export const EXPENSE_GRANT_PERMISSIONS = [
  "view_expenses",
  "manage_expenses",
  "manage_expense_budgets",
] as const;

/** An employee's individual grants, as stored on their profile. */
export type IndividualGrants = {
  can_manage_expenses?: boolean | null;
};

/**
 * A role's permissions plus whatever the owner switched on for this one
 * person. Never removes anything the role already gives.
 */
export function applyIndividualGrants(
  base: RolePermissions,
  grants: IndividualGrants | null | undefined
): RolePermissions {
  if (!grants?.can_manage_expenses) return base;
  const extra = EXPENSE_GRANT_PERMISSIONS.filter((p) => !base.back_office.includes(p));
  if (extra.length === 0 && base.back_office_enabled) return base;
  return {
    ...base,
    back_office_enabled: true,
    back_office: [...base.back_office, ...extra],
    grant_only: base.grant_only || !base.back_office_enabled,
  };
}

/** Does this person's role already give everything the Expenses grant would? */
export function roleHasExpenses(
  roleName: string | null | undefined,
  customRoles: RoleRow[] | null | undefined
): boolean {
  const p = resolvePermissions(roleName, customRoles);
  return p.back_office_enabled && EXPENSE_GRANT_PERMISSIONS.every((perm) => p.back_office.includes(perm));
}

/** Roles that may grant or revoke an individual employee's Expenses access. */
export const EXPENSE_PERMISSION_GRANTERS = PRICE_PERMISSION_GRANTERS;
