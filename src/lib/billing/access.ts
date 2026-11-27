import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth/session";
import type { Subscription, SubscriptionStatus } from "@/types/database";

/**
 * Subscription access gate — the single source of truth the app uses to
 * decide whether an org may use the POS.
 *
 *   active — full access (paid & current, or a legacy trial still running).
 *   grace  — past_due but inside the 3-day grace window. Full access, with
 *            escalating renewal warnings.
 *   locked — expired / paused / no subscription. Business modules blocked;
 *            only Overview / Subscription / Settings / Profile remain.
 *
 * The JS effective-status logic here MIRRORS the SQL
 * effective_subscription_status() and my_access_state() so the client gate,
 * the server render, and the middleware URL gate always agree.
 */
export type AccessState = "active" | "grace" | "locked";

export type SubscriptionAccess = {
  state: AccessState;
  locked: boolean;
  status: SubscriptionStatus | "none";
  planCode: string | null;
  planLabel: string | null;
  currentPeriodEnd: string | null;
  graceUntil: string | null;
  /** Whole days left in the grace window (only when state === "grace"). */
  graceDaysLeft: number | null;
};

const DAY_MS = 86_400_000;

function effectiveStatus(sub: Subscription): SubscriptionStatus {
  const now = Date.now();
  const periodEnd = sub.current_period_end
    ? new Date(sub.current_period_end).getTime()
    : null;
  const grace = sub.grace_until ? new Date(sub.grace_until).getTime() : null;

  if (sub.status === "past_due" && (grace == null || grace < now)) return "expired";
  if (sub.status === "canceled" && periodEnd != null && periodEnd < now) return "expired";
  if (sub.status === "trialing" && periodEnd != null && periodEnd < now) return "expired";
  return sub.status;
}

const LOCKED: SubscriptionAccess = {
  state: "locked",
  locked: true,
  status: "none",
  planCode: null,
  planLabel: null,
  currentPeriodEnd: null,
  graceUntil: null,
  graceDaysLeft: null,
};

/**
 * Resolve the current org's access state. React-cached per request so the
 * layout, sidebar provider, and page guards share one query.
 */
export const getSubscriptionAccess = cache(
  async (): Promise<SubscriptionAccess> => {
    const session = await getSessionContext();
    if (!session.organisation) return LOCKED;

    const supabase = await createClient();
    const { data: sub } = await supabase
      .from("subscriptions")
      .select("*, plan:plans(code, label)")
      .eq("org_id", session.organisation.id)
      .maybeSingle();

    if (!sub) return LOCKED;

    const subscription = sub as unknown as Subscription;
    const plan = (sub as { plan?: { code?: string; label?: string } }).plan;
    const eff = effectiveStatus(subscription);

    // active / trialing / canceled all keep full access: a canceled sub stays
    // usable until its paid period ends, at which point effectiveStatus()
    // above has already turned it into "expired" (→ locked). past_due is the
    // 3-day grace window. Everything else (expired, paused, none) is locked.
    let state: AccessState;
    if (eff === "active" || eff === "trialing" || eff === "canceled") state = "active";
    else if (eff === "past_due") state = "grace";
    else state = "locked";

    let graceDaysLeft: number | null = null;
    if (state === "grace" && subscription.grace_until) {
      const ms = new Date(subscription.grace_until).getTime() - Date.now();
      graceDaysLeft = Math.max(0, Math.ceil(ms / DAY_MS));
    }

    return {
      state,
      locked: state === "locked",
      status: subscription.status,
      planCode: plan?.code ?? null,
      planLabel: plan?.label ?? null,
      currentPeriodEnd: subscription.current_period_end ?? null,
      graceUntil: subscription.grace_until ?? null,
      graceDaysLeft,
    };
  }
);
