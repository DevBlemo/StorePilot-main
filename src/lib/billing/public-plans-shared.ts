/**
 * Types + formatters used by both the server-side plan loader and the
 * client-side pricing cards. Kept in a separate file (no "server-only"
 * directive, no Supabase imports) so it's safe to import from client
 * components — Next.js would otherwise refuse to bundle.
 */

import type { Capability } from "@/types/database";

export type PublicPlanHighlight = {
  capabilityKey: string;
  label: string;
  /** Quota number, "Unlimited", boolean indicator, or enum label. */
  display: string;
  emphasized: boolean;
};

export type PublicPlan = {
  id: string;
  code: string;
  label: string;
  description: string | null;
  sortOrder: number;
  currency: string;
  monthlyPriceCents: number | null;
  yearlyPriceCents: number | null;
  highlights: PublicPlanHighlight[];
  metadata: Record<string, unknown>;
};

/** Pretty-print a price in the plan's currency. */
export function formatPrice(cents: number, currency: string): string {
  const amount = cents / 100;
  const symbol = CURRENCY_SYMBOLS[currency] ?? currency;
  return `${symbol} ${amount.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCapabilityValue(
  cap: Capability,
  value: unknown
): string | null {
  switch (cap.type) {
    case "boolean":
      return value === true || value === "true" ? "Yes" : "No";
    case "quota": {
      const n = typeof value === "number" ? value : Number(value);
      if (Number.isNaN(n)) return null;
      if (n === -1) return "Unlimited";
      return formatQuota(n, cap.quota_unit);
    }
    case "enum": {
      const v = typeof value === "string" ? value : String(value);
      const clean = v.replace(/^"|"$/g, "");
      return ENUM_LABELS[clean] ?? prettify(clean);
    }
    default:
      return null;
  }
}

const ENUM_LABELS: Record<string, string> = {
  none: "No API access",
  read: "Read-only API",
  full: "Full API access",
  email: "Email support",
  email_chat: "Email + chat support",
  phone: "Phone support",
  dedicated_csm: "Dedicated CSM",
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  GHS: "GH₵",
  NGN: "₦",
  KES: "KSh",
  USD: "$",
  EUR: "€",
  GBP: "£",
  ZAR: "R",
};

function formatQuota(n: number, unit: string | null): string {
  const noun = unit ? (n === 1 ? singular(unit) : unit) : "";
  return noun ? `${n.toLocaleString()} ${noun}` : n.toLocaleString();
}

function singular(unit: string): string {
  if (unit.endsWith("ies")) return unit.slice(0, -3) + "y";
  if (unit.endsWith("s")) return unit.slice(0, -1);
  return unit;
}

function prettify(s: string): string {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
