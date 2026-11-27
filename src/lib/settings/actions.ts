"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type {
  OrgSettings,
  TenantFeatureFlags,
  TenantTheme,
  NotificationPrefs,
  LoyaltySettings,
  InvoiceTemplate,
} from "@/types/database";
import { assertCapability } from "@/lib/capabilities/enforce";

/**
 * Settings Server Actions
 * ─────────────────────────────────────────────────────────────────────────────
 * Features, theme/branding, and notification preferences.
 * All actions update the user's current organisation (RLS enforces isolation,
 * and RLS UPDATE policies require admin/manager/super_admin role).
 */

export type SettingsActionResult =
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

// ─── Theme / Branding (settings.theme) ───────────────────────────────────────

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export async function updateThemeAction(
  _prev: SettingsActionResult | null,
  formData: FormData
): Promise<SettingsActionResult> {
  const primaryColor = String(formData.get("primary_color") ?? "").trim();
  const accentColor = String(formData.get("accent_color") ?? "").trim();
  const businessNameDisplay = String(
    formData.get("business_name_display") ?? ""
  ).trim();
  const logoUrl = String(formData.get("logo_url") ?? "").trim();
  const faviconUrl = String(formData.get("favicon_url") ?? "").trim();

  if (!HEX_RE.test(primaryColor)) {
    return {
      ok: false,
      error: "Primary color must be a valid hex code (e.g. #96ca2d)",
    };
  }
  if (!HEX_RE.test(accentColor)) {
    return {
      ok: false,
      error: "Accent color must be a valid hex code (e.g. #bdf271)",
    };
  }

  const { supabase, orgId } = await getUserOrgId();
  if (!orgId) {
    return { ok: false, error: "No organisation found for your account" };
  }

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

  const existingSettings = (org.settings ?? {}) as Partial<OrgSettings>;
  const nextTheme: TenantTheme = {
    primary_color: primaryColor,
    accent_color: accentColor,
    business_name_display: businessNameDisplay,
    logo_url: logoUrl || undefined,
    favicon_url: faviconUrl || undefined,
  };

  const { error } = await supabase
    .from("organisations")
    .update({
      settings: { ...existingSettings, theme: nextTheme },
    })
    .eq("id", orgId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/", "layout");
  return { ok: true, message: "Branding updated" };
}

// ─── Notification Preferences (settings.notifications) ───────────────────────

export async function updateNotificationsAction(
  _prev: SettingsActionResult | null,
  formData: FormData
): Promise<SettingsActionResult> {
  const email = String(formData.get("notification_email") ?? "").trim();

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Please enter a valid notification email" };
  }

  const { supabase, orgId } = await getUserOrgId();
  if (!orgId) {
    return { ok: false, error: "No organisation found for your account" };
  }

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

  // Repeat window for an unresolved low/out episode. Anything unparseable
  // falls back to 0 — "announce once" is the quiet default, and a bad value
  // must never turn into a daily mailshot.
  const rawRepeat = Number(formData.get("stock_alert_repeat_days") ?? 0);
  const repeatDays =
    Number.isFinite(rawRepeat) && rawRepeat > 0
      ? Math.min(365, Math.floor(rawRepeat))
      : 0;

  const existingSettings = (org.settings ?? {}) as Partial<OrgSettings>;
  const next: NotificationPrefs = {
    notification_email: email,
    low_stock_alert: formData.get("low_stock_alert") === "on",
    out_of_stock_alert: formData.get("out_of_stock_alert") === "on",
    stock_alert_repeat_days: repeatDays,
    daily_summary_email: formData.get("daily_summary_email") === "on",
    refund_approval_email: formData.get("refund_approval_email") === "on",
    new_order_email: formData.get("new_order_email") === "on",
    failed_sync_alert: formData.get("failed_sync_alert") === "on",
  };

  const { error } = await supabase
    .from("organisations")
    .update({
      settings: { ...existingSettings, notifications: next },
    })
    .eq("id", orgId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/", "layout");
  return { ok: true, message: "Notification preferences saved" };
}

// ─── Invoice Template (settings.invoice_template) ───────────────────────────

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export async function updateInvoiceTemplateAction(
  _prev: SettingsActionResult | null,
  formData: FormData
): Promise<SettingsActionResult> {
  // The design page posts the whole draft as one JSON field. Every key is
  // checked here; anything unknown or out of range is dropped or refused.
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(String(formData.get("template") ?? "{}"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error();
  } catch {
    return { ok: false, error: "Couldn't read the invoice design. Please try again." };
  }

  const text = (key: string, max: number) => {
    const v = raw[key];
    return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
  };
  const flag = (key: string) => (typeof raw[key] === "boolean" ? (raw[key] as boolean) : undefined);
  const oneOf = <T extends string>(key: string, allowed: readonly T[]) =>
    allowed.includes(raw[key] as T) ? (raw[key] as T) : undefined;
  const url = (key: string) => {
    const v = text(key, 1000);
    return v && /^https?:\/\//i.test(v) ? v : undefined;
  };

  const primaryColor = text("primary_color", 7);
  if (primaryColor && !HEX_COLOR_RE.test(primaryColor)) {
    return { ok: false, error: "Colour must be a 6-digit hex code (e.g. #96ca2d)" };
  }
  const prefix = typeof raw.invoice_prefix === "string" ? raw.invoice_prefix.trim() : undefined;
  if (prefix !== undefined && !/^[A-Za-z0-9/_-]{1,10}$/.test(prefix)) {
    return {
      ok: false,
      error: "Invoice number prefix can be up to 10 letters, numbers, dashes or slashes.",
    };
  }

  const template: InvoiceTemplate = {
    style: oneOf("style", ["classic", "modern", "minimal", "bold"] as const),
    font: oneOf("font", ["sans", "serif", "mono"] as const),
    primary_color: primaryColor,
    logo_url: url("logo_url"),
    logo_size: oneOf("logo_size", ["sm", "md", "lg"] as const),
    show_business_name: flag("show_business_name"),
    business_address: text("business_address", 300),
    business_phone: text("business_phone", 60),
    business_email: text("business_email", 120),
    business_website: text("business_website", 120),
    document_title: text("document_title", 40),
    bill_to_label: text("bill_to_label", 40),
    show_tax_column: flag("show_tax_column"),
    show_item_descriptions: flag("show_item_descriptions"),
    show_payment_history: flag("show_payment_history"),
    show_status_badge: flag("show_status_badge"),
    show_powered_by: flag("show_powered_by"),
    terms: text("terms", 2000),
    footer: text("footer", 500),
    signature_label: text("signature_label", 60),
    signature_url: url("signature_url"),
    show_tax_id: flag("show_tax_id") ?? false,
    tax_id: text("tax_id", 60),
    bank_details: text("bank_details", 1000),
  };
  // Leave unset keys out entirely, so defaults keep applying to them.
  for (const k of Object.keys(template) as (keyof InvoiceTemplate)[]) {
    if (template[k] === undefined) delete template[k];
  }

  // Plan check, as on the page itself. "No branch" (the All branches view)
  // isn't a plan refusal, so it doesn't block saving.
  const allowed = await assertCapability("invoicing.custom_template");
  if (!allowed.ok && allowed.code === "denied") {
    return { ok: false, error: allowed.error };
  }

  const { supabase, orgId } = await getUserOrgId();
  if (!orgId) {
    return { ok: false, error: "No organisation found for your account" };
  }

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

  const settings = (org.settings ?? {}) as Partial<OrgSettings>;

  const { error } = await supabase
    .from("organisations")
    .update({
      settings: {
        ...settings,
        invoice_template: template,
        ...(prefix !== undefined ? { invoice_prefix: prefix } : {}),
      },
    })
    .eq("id", orgId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Invoice design saved" };
}

// ─── Loyalty Program Settings (settings.loyalty + features.enable_loyalty_program) ──

const MANAGER_ROLES = new Set(["owner", "admin", "manager", "super_admin"]);

/**
 * Save the org-wide loyalty program rules. The "enabled" flag mirrors
 * `features.enable_loyalty_program` so the existing feature-flag plumbing
 * can decide whether to surface earn/redeem UI elsewhere.
 */
export async function updateLoyaltySettingsAction(
  _prev: SettingsActionResult | null,
  formData: FormData
): Promise<SettingsActionResult> {
  const enabled = formData.get("enabled") === "on";
  const earnRaw = String(formData.get("earn_points_per_unit") ?? "").trim();
  const redeemRaw = String(
    formData.get("redeem_value_per_point") ?? ""
  ).trim();
  const minRedeemRaw = String(
    formData.get("min_redeem_points") ?? ""
  ).trim();

  const earn = parseFloat(earnRaw);
  const redeem = parseFloat(redeemRaw);
  const minRedeem = minRedeemRaw ? parseInt(minRedeemRaw, 10) : 0;

  if (!Number.isFinite(earn) || earn < 0) {
    return { ok: false, error: "Earn rate must be 0 or greater" };
  }
  if (!Number.isFinite(redeem) || redeem < 0) {
    return { ok: false, error: "Redeem value must be 0 or greater" };
  }
  if (!Number.isFinite(minRedeem) || minRedeem < 0) {
    return { ok: false, error: "Minimum redemption must be 0 or greater" };
  }

  const { supabase, orgId } = await getUserOrgId();
  if (!orgId) {
    return { ok: false, error: "No organisation found for your account" };
  }

  const { data: org, error: loadError } = await supabase
    .from("organisations")
    .select("settings, features")
    .eq("id", orgId)
    .maybeSingle();
  if (loadError || !org) {
    return {
      ok: false,
      error: friendlyErrorMessage(loadError, "Organisation not found"),
    };
  }

  const settings = (org.settings ?? {}) as Partial<OrgSettings>;
  const features = (org.features ?? {}) as Partial<TenantFeatureFlags>;

  const nextLoyalty: LoyaltySettings = {
    earn_points_per_unit: earn,
    redeem_value_per_point: redeem,
    min_redeem_points: minRedeem || undefined,
  };

  const { error } = await supabase
    .from("organisations")
    .update({
      settings: { ...settings, loyalty: nextLoyalty },
      features: { ...features, enable_loyalty_program: enabled },
    })
    .eq("id", orgId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/", "layout");
  return { ok: true, message: "Loyalty program updated" };
}

export type LoyaltyCampaignTarget =
  | { kind: "all" }
  | { kind: "tier"; tier: string }
  | { kind: "ids"; customer_ids: string[] };

export type LoyaltyCampaignResult =
  | { ok: true; granted_to: number; total_points: number; message: string }
  | { ok: false; error: string };

/**
 * Run a loyalty campaign — grant a fixed number of bonus points to every
 * customer matching `target`. Each grant writes a row to `loyalty_ledger`
 * via the existing `adjust_loyalty_points` RPC, which keeps the audit trail
 * clean and enforces manager-only authorisation.
 */
export async function runLoyaltyCampaignAction(input: {
  target: LoyaltyCampaignTarget;
  points: number;
  reason: string;
}): Promise<LoyaltyCampaignResult> {
  if (!Number.isInteger(input.points) || input.points === 0) {
    return { ok: false, error: "Bonus points must be a non-zero whole number" };
  }
  if (!input.reason.trim()) {
    return { ok: false, error: "A reason is required for loyalty campaigns" };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id, role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Profile not found" };

  if (!MANAGER_ROLES.has((profile.role ?? "").toLowerCase())) {
    return {
      ok: false,
      error: "Only an org admin can run loyalty campaigns",
    };
  }

  // Resolve target customer IDs — RLS already scopes the query to the org.
  let customerIds: string[] = [];
  if (input.target.kind === "ids") {
    customerIds = input.target.customer_ids.filter(Boolean);
  } else {
    let q = supabase.from("customers").select("id").eq("org_id", profile.org_id);
    if (input.target.kind === "tier") {
      q = q.eq("loyalty_tier", input.target.tier);
    }
    const { data, error } = await q;
    if (error) return { ok: false, error: friendlyErrorMessage(error) };
    customerIds = (data as { id: string }[] | null)?.map((c) => c.id) ?? [];
  }

  if (customerIds.length === 0) {
    return { ok: false, error: "No customers matched this campaign" };
  }

  // Run the RPC for each customer. The DB is the only authority on points
  // balances and writes the ledger entry — we keep the loop here to enforce
  // per-row failure isolation (one bad customer doesn't kill the whole run).
  let granted = 0;
  let lastError: string | null = null;
  for (const customerId of customerIds) {
    const { error } = await supabase.rpc("adjust_loyalty_points", {
      p_customer_id: customerId,
      p_delta: input.points,
      p_notes: input.reason.trim(),
    });
    if (error) {
      lastError = friendlyErrorMessage(error);
      continue;
    }
    granted += 1;
  }

  if (granted === 0) {
    return {
      ok: false,
      error: lastError ?? "Could not grant any points",
    };
  }

  return {
    ok: true,
    granted_to: granted,
    total_points: granted * input.points,
    message: `${input.points >= 0 ? "+" : ""}${input.points} points granted to ${granted} customer${granted === 1 ? "" : "s"}`,
  };
}
