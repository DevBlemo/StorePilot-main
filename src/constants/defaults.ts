/**
 * Default configurations for new tenants.
 * These are applied during onboarding and can be overridden per organisation.
 */

import type {
  OrgSettings,
  TenantFeatureFlags,
  IndustryType,
} from "@/types/database";

/** Default feature flags by industry type */
export const INDUSTRY_FEATURE_DEFAULTS: Record<
  IndustryType,
  Partial<TenantFeatureFlags>
> = {
  retail: {
    enable_batch_expiry_tracking: false,
    enable_loyalty_program: true,
    enable_table_management: false,
    enable_kitchen_display: false,
    enable_purchase_orders: true,
    enable_credit_management: true,
    enable_multi_currency: false,
    enable_ai_forecasting: false,
    enable_whatsapp_integration: true,
    enable_prescription_logging: false,
    enable_weight_based_pricing: false,
    enable_tiered_pricing: false,
    enable_delivery_management: false,
  },
  supermarket: {
    enable_batch_expiry_tracking: true,
    enable_loyalty_program: true,
    enable_table_management: false,
    enable_kitchen_display: false,
    enable_purchase_orders: true,
    enable_credit_management: false,
    enable_multi_currency: false,
    enable_ai_forecasting: true,
    enable_whatsapp_integration: true,
    enable_prescription_logging: false,
    enable_weight_based_pricing: true,
    enable_tiered_pricing: false,
    enable_delivery_management: false,
  },
  pharmacy: {
    enable_batch_expiry_tracking: true,
    enable_loyalty_program: false,
    enable_table_management: false,
    enable_kitchen_display: false,
    enable_purchase_orders: true,
    enable_credit_management: true,
    enable_multi_currency: false,
    enable_ai_forecasting: true,
    enable_whatsapp_integration: true,
    enable_prescription_logging: true,
    enable_weight_based_pricing: false,
    enable_tiered_pricing: false,
    enable_delivery_management: false,
  },
  restaurant: {
    enable_batch_expiry_tracking: false,
    enable_loyalty_program: true,
    enable_table_management: true,
    enable_kitchen_display: true,
    enable_purchase_orders: true,
    enable_credit_management: false,
    enable_multi_currency: false,
    enable_ai_forecasting: false,
    enable_whatsapp_integration: true,
    enable_prescription_logging: false,
    enable_weight_based_pricing: false,
    enable_tiered_pricing: false,
    enable_delivery_management: true,
  },
  wholesale: {
    enable_batch_expiry_tracking: false,
    enable_loyalty_program: false,
    enable_table_management: false,
    enable_kitchen_display: false,
    enable_purchase_orders: true,
    enable_credit_management: true,
    enable_multi_currency: true,
    enable_ai_forecasting: true,
    enable_whatsapp_integration: true,
    enable_prescription_logging: false,
    enable_weight_based_pricing: false,
    enable_tiered_pricing: true,
    enable_delivery_management: true,
  },
  custom: {
    enable_batch_expiry_tracking: false,
    enable_loyalty_program: false,
    enable_table_management: false,
    enable_kitchen_display: false,
    enable_purchase_orders: false,
    enable_credit_management: false,
    enable_multi_currency: false,
    enable_ai_forecasting: false,
    enable_whatsapp_integration: false,
    enable_prescription_logging: false,
    enable_weight_based_pricing: false,
    enable_tiered_pricing: false,
    enable_delivery_management: false,
  },
};

/** Plan-based limits */
export const PLAN_LIMITS: Record<
  string,
  Pick<TenantFeatureFlags, "max_branches" | "max_users" | "max_products">
> = {
  starter: { max_branches: 1, max_users: 5, max_products: 500 },
  growth: { max_branches: 5, max_users: 25, max_products: 10000 },
  enterprise: { max_branches: 100, max_users: 500, max_products: 1000000 },
};

/** Default org settings applied during onboarding */
export const DEFAULT_ORG_SETTINGS: OrgSettings = {
  currency: "GHS",
  locale: "en-GH",
  timezone: "Africa/Accra",
  tax_label: "VAT",
  default_tax_rate: 0.15,
  tax_inclusive_pricing: false,
  receipt_header: "",
  receipt_footer: "Thank you for your purchase!",
  invoice_prefix: "INV",
  invoice_next_number: 1,
  low_stock_threshold: 10,
  allow_negative_stock: false,
  require_customer_for_credit: true,
  cashier_max_discount_percent: 5,
  refund_requires_manager_pin: true,
  auto_print_receipt: true,
  theme: {
    primary_color: "#96ca2d",
    accent_color: "#bdf271",
    business_name_display: "",
  },
  payment_methods_enabled: ["cash", "mobile_money"],
};

/** Supported currencies */
export const SUPPORTED_CURRENCIES = [
  { code: "GHS", name: "Ghana Cedi", symbol: "GH₵" },
  { code: "NGN", name: "Nigerian Naira", symbol: "₦" },
  { code: "KES", name: "Kenyan Shilling", symbol: "KSh" },
  { code: "TZS", name: "Tanzanian Shilling", symbol: "TSh" },
  { code: "UGX", name: "Ugandan Shilling", symbol: "USh" },
  { code: "ZAR", name: "South African Rand", symbol: "R" },
  { code: "USD", name: "US Dollar", symbol: "$" },
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "GBP", name: "British Pound", symbol: "£" },
  { code: "XOF", name: "West African CFA Franc", symbol: "CFA" },
] as const;

/** Supported payment providers per region */
export const PAYMENT_PROVIDERS = {
  paystack: { name: "Paystack", regions: ["GH", "NG", "KE", "ZA"] },
  flutterwave: { name: "Flutterwave", regions: ["GH", "NG", "KE", "TZ", "UG", "ZA"] },
  stripe: { name: "Stripe", regions: ["international"] },
  mtn_momo: { name: "MTN Mobile Money", regions: ["GH", "UG", "RW", "CI"] },
  mpesa: { name: "M-Pesa", regions: ["KE", "TZ"] },
} as const;
