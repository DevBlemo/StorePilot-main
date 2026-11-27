/**
 * Stock alerts — the shared vocabulary.
 * ─────────────────────────────────────────────────────────────────────────────
 * Imported by the dispatcher, the email template and the settings UI, so it
 * stays free of `server-only` and of any Supabase import.
 *
 * The levels here are the two *actionable* members of StockStatus. `in_stock`
 * deliberately has no alert level: recovery is not an event anyone needs
 * emailing about, and modelling it as a third level would invite someone to
 * add a "back in stock" mailshot to a list that already fires on every sale.
 */

import type { NotificationPrefs, StockAlertLevel } from "@/types/database";

export const STOCK_ALERT_LEVELS: StockAlertLevel[] = [
  "low_stock",
  "out_of_stock",
];

export const STOCK_ALERT_LABELS: Record<StockAlertLevel, string> = {
  low_stock: "Low stock",
  out_of_stock: "Out of stock",
};

/** Headline used as the email subject and in the history list. */
export const STOCK_ALERT_HEADLINES: Record<StockAlertLevel, string> = {
  low_stock: "Reorder point reached",
  out_of_stock: "Out of stock",
};

/** The one-line "so what" that leads every alert email. */
export const STOCK_ALERT_ACTIONS: Record<StockAlertLevel, string> = {
  low_stock:
    "Raise a purchase order or restock these items before they run out.",
  out_of_stock:
    "These items cannot be sold until they are restocked. Restock or reorder them now.",
};

/**
 * Which preference switch governs a level. Both default to ON when absent:
 * an org that saved its preferences before out-of-stock alerts existed should
 * get them, and the whole point of the feature is that it works unconfigured.
 */
export function isLevelEnabled(
  prefs: Partial<NotificationPrefs> | null | undefined,
  level: StockAlertLevel
): boolean {
  if (level === "low_stock") return prefs?.low_stock_alert ?? true;
  return prefs?.out_of_stock_alert ?? true;
}

/** Repeat-chase window in days. 0 = announce each episode exactly once. */
export function repeatDays(
  prefs: Partial<NotificationPrefs> | null | undefined
): number {
  const raw = Number(prefs?.stock_alert_repeat_days ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(365, Math.floor(raw));
}

/** Options offered in the settings UI for the repeat window. */
export const REPEAT_DAY_OPTIONS = [
  { value: 0, label: "Never — one email per episode" },
  { value: 1, label: "Every day while unresolved" },
  { value: 3, label: "Every 3 days while unresolved" },
  { value: 7, label: "Every week while unresolved" },
] as const;

/**
 * Same shape the app's own email validation uses elsewhere. Kept in step with
 * the CHECK constraint on stock_notification_recipients, so a form that
 * accepts an address never hands the database one it will reject.
 */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase();
}
