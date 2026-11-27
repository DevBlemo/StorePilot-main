"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type {
  IndustryType,
  OrgSettings,
  PaymentMethod,
} from "@/types/database";

/**
 * Organisation Server Actions
 * ─────────────────────────────────────────────────────────────────────────────
 * Only users with `manage_features` permission should reach these actions —
 * the /organisation page is guarded by SettingsGuard. Server actions do a
 * final RLS check: RLS only allows profiles.role in ('admin','manager',
 * 'super_admin') to update their own org row.
 */

const VALID_INDUSTRIES: IndustryType[] = [
  "retail",
  "supermarket",
  "pharmacy",
  "restaurant",
  "wholesale",
  "custom",
];

const VALID_PAYMENT_METHODS: PaymentMethod[] = [
  "cash",
  "card",
  "mobile_money",
  "bank_transfer",
  "store_credit",
];

export type OrgActionResult =
  | { ok: true; message?: string }
  | { ok: false; error: string };

async function getUserOrgId() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, orgId: null as string | null };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .maybeSingle();

  return { supabase, orgId: (profile?.org_id as string | undefined) ?? null };
}

// ─── Update Organisation (name + industry) ───────────────────────────────────

export async function updateOrganisationAction(
  _prev: OrgActionResult | null,
  formData: FormData
): Promise<OrgActionResult> {
  const name = String(formData.get("name") ?? "").trim();
  const industry = String(formData.get("industry") ?? "").trim() as IndustryType;

  if (!name) return { ok: false, error: "Business name is required" };
  if (!VALID_INDUSTRIES.includes(industry)) {
    return { ok: false, error: "Please select a valid industry" };
  }

  const { supabase, orgId } = await getUserOrgId();
  if (!orgId) return { ok: false, error: "No organisation found for your account" };

  const { error } = await supabase
    .from("organisations")
    .update({ name, industry })
    .eq("id", orgId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/", "layout");
  return { ok: true, message: "Organisation updated" };
}

// ─── Update Organisation Settings (jsonb merge) ──────────────────────────────

export async function updateOrgSettingsAction(
  _prev: OrgActionResult | null,
  formData: FormData
): Promise<OrgActionResult> {
  const { supabase, orgId } = await getUserOrgId();
  if (!orgId) return { ok: false, error: "No organisation found for your account" };

  // Load existing settings so we can merge (never wipe unknown fields)
  const { data: org, error: loadError } = await supabase
    .from("organisations")
    .select("settings")
    .eq("id", orgId)
    .maybeSingle();

  if (loadError || !org) {
    return {
      ok: false,
      error: friendlyErrorMessage(loadError, "Organisation not found"),
    };
  }

  const existing = (org.settings ?? {}) as Partial<OrgSettings>;

  const currency = String(formData.get("currency") ?? existing.currency ?? "GHS");
  const locale = String(formData.get("locale") ?? existing.locale ?? "en-GH");
  const timezone = String(
    formData.get("timezone") ?? existing.timezone ?? "Africa/Accra"
  );
  const taxLabel = String(formData.get("tax_label") ?? existing.tax_label ?? "VAT");
  const taxRateRaw = formData.get("default_tax_rate");
  const defaultTaxRate =
    taxRateRaw !== null && taxRateRaw !== ""
      ? Number(taxRateRaw)
      : (existing.default_tax_rate ?? 0);
  const taxInclusive = formData.get("tax_inclusive_pricing") === "on";

  const receiptHeader = String(
    formData.get("receipt_header") ?? existing.receipt_header ?? ""
  );
  const receiptFooter = String(
    formData.get("receipt_footer") ?? existing.receipt_footer ?? ""
  );
  const invoicePrefix = String(
    formData.get("invoice_prefix") ?? existing.invoice_prefix ?? "INV"
  );

  const lowStockRaw = formData.get("low_stock_threshold");
  const lowStockThreshold =
    lowStockRaw !== null && lowStockRaw !== ""
      ? Math.max(0, Math.floor(Number(lowStockRaw)))
      : (existing.low_stock_threshold ?? 10);

  const cashierDiscountRaw = formData.get("cashier_max_discount_percent");
  const cashierMaxDiscount =
    cashierDiscountRaw !== null && cashierDiscountRaw !== ""
      ? Math.max(0, Math.min(100, Number(cashierDiscountRaw)))
      : (existing.cashier_max_discount_percent ?? 5);

  const requireCustomerForCredit =
    formData.get("require_customer_for_credit") === "on";
  const refundRequiresManagerPin =
    formData.get("refund_requires_manager_pin") === "on";
  const autoPrintReceipt = formData.get("auto_print_receipt") === "on";

  // Payment methods come as multiple "payment_methods" entries
  const paymentMethods = (formData.getAll("payment_methods") as string[])
    .filter((m): m is PaymentMethod =>
      VALID_PAYMENT_METHODS.includes(m as PaymentMethod)
    );

  if (Number.isNaN(defaultTaxRate) || defaultTaxRate < 0 || defaultTaxRate > 1) {
    return {
      ok: false,
      error: "Tax rate must be a number between 0 and 1 (e.g. 0.15 for 15%)",
    };
  }
  if (paymentMethods.length === 0) {
    return { ok: false, error: "At least one payment method must be enabled" };
  }

  const merged: OrgSettings = {
    ...(existing as OrgSettings),
    currency,
    locale,
    timezone,
    tax_label: taxLabel,
    default_tax_rate: defaultTaxRate,
    tax_inclusive_pricing: taxInclusive,
    receipt_header: receiptHeader,
    receipt_footer: receiptFooter,
    invoice_prefix: invoicePrefix,
    invoice_next_number: existing.invoice_next_number ?? 1,
    low_stock_threshold: lowStockThreshold,
    require_customer_for_credit: requireCustomerForCredit,
    cashier_max_discount_percent: cashierMaxDiscount,
    refund_requires_manager_pin: refundRequiresManagerPin,
    auto_print_receipt: autoPrintReceipt,
    theme: existing.theme ?? {
      primary_color: "#96ca2d",
      accent_color: "#bdf271",
      business_name_display: "",
    },
    payment_methods_enabled: paymentMethods,
  };

  const { error } = await supabase
    .from("organisations")
    .update({ settings: merged })
    .eq("id", orgId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/", "layout");
  return { ok: true, message: "Settings saved" };
}
