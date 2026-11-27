/**
 * Capability resolver types — mirrors the jsonb shape returned by the
 * `resolve_capability()` SQL function in 00035.
 *
 * Plan/capability data is database-driven, so application code never
 * imports raw plan codes or hardcoded entitlements. This module is
 * the only typed surface between the SQL resolver and the rest of
 * the app.
 */

import type {
  CapabilityType,
  CapabilityScope,
  SubscriptionStatus,
} from "@/types/database";

export type { CapabilityType, CapabilityScope, SubscriptionStatus };

/**
 * Where the resolved value came from. Useful for UI affordances ("granted
 * by support" badges, "expired plan" warnings, etc.) — never branch on
 * this for entitlement decisions; trust `allowed` and `value`.
 */
export type CapabilitySource =
  | "branch_override"
  | "org_override"
  | "branch_plan"
  | "plan"
  | "default"
  | "expired"
  | "unknown";

/**
 * Quota-only sub-object on the resolved response. Two distinct "full"
 * states matter:
 *   - `at_limit`: used == limit. New writes will be rejected, but the
 *      org isn't *over* the limit — e.g. a customer used their 25th
 *      invoice this month.
 *   - `over_limit`: used > limit. Only happens after a downgrade —
 *      existing data is preserved, but no new entries until the
 *      customer either upgrades back or removes existing rows.
 *
 * Call sites should still use `consumeQuota` / `checkLifetimeQuota`
 * for write-time enforcement (atomic). These flags are for display.
 */
export interface ResolvedQuotaUsage {
  used: number;
  limit: number;
  /** null when unlimited */
  remaining: number | null;
  unlimited: boolean;
  over_limit: boolean;
  at_limit: boolean;
  period_start: string;
  period_end: string;
}

export interface ResolvedOverride {
  id: string;
  reason: string;
  granted_at: string;
  expires_at: string | null;
}

/**
 * The full resolved-entitlement record for one (branch, capability) pair.
 * 1:1 with the jsonb returned by `resolve_capability()` in SQL.
 */
export interface ResolvedCapability {
  capability_key: string;
  type: CapabilityType;
  scope: CapabilityScope;
  /** True when the capability is active (boolean=true, quota>0 or -1, enum set). */
  allowed: boolean;
  /** Raw value: boolean | number | string | null. Type depends on `type`. */
  value: unknown;
  source: CapabilitySource;
  plan_id: string | null;
  subscription_status: SubscriptionStatus;
  /** True when subscription is past_due but inside grace_until window. */
  in_grace: boolean;
  grace_until: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  /** Populated only when type === 'quota'. */
  usage: ResolvedQuotaUsage | null;
  /** Populated only when source is *_override. */
  override: ResolvedOverride | null;
}

/** Map of capability key → resolved record, returned by `resolveCapabilities`. */
export type ResolvedCapabilityMap = Record<string, ResolvedCapability>;

/**
 * Thrown by `consumeQuota()` when an increment would push usage past the
 * limit. The transaction that called it has already been rolled back by
 * the database — the caller's job is to surface the error.
 */
export class QuotaExceededError extends Error {
  readonly code = "quota_exceeded" as const;
  constructor(
    public readonly capabilityKey: string,
    public readonly used: number | null,
    public readonly limit: number | null,
    public readonly inGrace: boolean,
    cause?: unknown
  ) {
    super(
      `Quota exceeded for ${capabilityKey}: used=${used ?? "?"}, limit=${
        limit ?? "?"
      }`
    );
    this.name = "QuotaExceededError";
    if (cause) (this as unknown as { cause?: unknown }).cause = cause;
  }
}

/** Thrown when `requireCapability` is called and the entitlement is not granted. */
export class CapabilityDeniedError extends Error {
  readonly code = "capability_denied" as const;
  constructor(
    public readonly capabilityKey: string,
    public readonly resolved: ResolvedCapability | null
  ) {
    super(`Capability denied: ${capabilityKey}`);
    this.name = "CapabilityDeniedError";
  }
}

/** Boolean-typed capability value getter. Coerces value safely. */
export function asBoolean(c: ResolvedCapability): boolean {
  return c.type === "boolean" && Boolean(c.value);
}

/** Quota-typed capability value getter. -1 → Infinity for ergonomic comparisons. */
export function asQuotaLimit(c: ResolvedCapability): number {
  if (c.type !== "quota") return 0;
  const n = typeof c.value === "number" ? c.value : Number(c.value);
  if (!Number.isFinite(n)) return 0;
  return n === -1 ? Number.POSITIVE_INFINITY : n;
}

/** Enum-typed capability value getter. */
export function asEnum(c: ResolvedCapability): string | null {
  if (c.type !== "enum") return null;
  return typeof c.value === "string" ? c.value : null;
}
