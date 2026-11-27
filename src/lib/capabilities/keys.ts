/**
 * Capability key registry.
 *
 * Source of truth for entitlements is the `capabilities` table — this
 * module exists purely to give TypeScript autocomplete for the keys
 * we ship at launch. Adding a new key in the DB without listing it
 * here does not break anything; references just lose autocomplete
 * until a developer updates the registry.
 *
 * The `(string & {})` intersection on CapabilityKey preserves
 * autocomplete for known keys while allowing arbitrary strings to
 * pass type-checks — important for admin-defined capabilities that
 * legitimately don't exist in the registry yet.
 */

export const CAPABILITY_KEYS = [
  // Lifetime quotas
  "branches.count",
  "staff.active",
  "products.count",
  "tills.count",
  // Monthly quotas
  "invoices.monthly",
  // Boolean feature gates
  "receipts.email",
  "reports.full_export",
  "inventory.stocktake",
  "inventory.purchase_orders",
  "loyalty.program",
  "invoicing.quotations",
  "invoicing.custom_template",
  "invoicing.whatsapp_send",
  "reporting.vat_gra",
  "inventory.branch_transfers",
  "production.bom",
  "dining.tables_kds",
  "invoicing.recurring",
  "inventory.valuation_heatmap",
  "multi_currency",
  "whitelabel.custom_domain",
  // Enums
  "api.access",
  "support.tier",
] as const;

export type KnownCapabilityKey = (typeof CAPABILITY_KEYS)[number];

/**
 * Capability key as used at call sites. Known keys autocomplete; arbitrary
 * strings are also accepted because the DB can declare new keys without
 * a code release.
 */
export type CapabilityKey = KnownCapabilityKey | (string & {});

/** Common enum value sets — sourced from migration 00036 seeds. */
export const API_ACCESS_LEVELS = ["none", "read", "full"] as const;
export type ApiAccessLevel = (typeof API_ACCESS_LEVELS)[number];

export const SUPPORT_TIERS = [
  "email",
  "email_chat",
  "phone",
  "dedicated_csm",
] as const;
export type SupportTier = (typeof SUPPORT_TIERS)[number];

/** Compare enum values by rank; higher is more permissive. */
const ENUM_RANK: Record<string, number> = {
  // api.access
  none: 0,
  read: 10,
  full: 20,
  // support.tier
  email: 0,
  email_chat: 10,
  phone: 20,
  dedicated_csm: 30,
};

export function compareEnumValues(a: string, b: string): number {
  return (ENUM_RANK[a] ?? 0) - (ENUM_RANK[b] ?? 0);
}

export function enumValueAtLeast(value: string, minimum: string): boolean {
  return compareEnumValues(value, minimum) >= 0;
}
