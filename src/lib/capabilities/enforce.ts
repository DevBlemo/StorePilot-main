import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  resolveCapability,
  pickResolutionBranch,
} from "./resolver";
import {
  CapabilityDeniedError,
  QuotaExceededError,
  asQuotaLimit,
  type ResolvedCapability,
} from "./types";
import type { CapabilityKey } from "./keys";

/**
 * Enforcement primitives — sit on top of the resolver and provide the
 * three patterns call sites actually need:
 *
 *   requireCapability(key)   — page/layout guard, redirects if denied.
 *   assertCapability(key)    — server-action guard, returns discriminated
 *                              result so the action can surface friendly
 *                              errors to the form.
 *   consumeQuota(key, n)     — atomic increment-and-check for write paths
 *                              that consume quota (invoice create, product
 *                              create, etc.). Rolls back transaction on
 *                              overage via SQL exception.
 *
 * These are deliberately separate from the role-based `requirePermission`
 * in `src/lib/auth/guard.ts` — a request must clear *both* gates.
 * Permissions answer "is this user allowed to do X?", capabilities
 * answer "does this org/branch's plan include X?". They're orthogonal.
 */

interface RequireOptions {
  /** Override the branch to evaluate against. */
  branchId?: string;
  /** Where to send the user when the capability is denied. */
  redirectTo?: string;
}

/**
 * Page/layout guard. Resolves the capability for the current branch and
 * redirects to the upgrade page if it isn't allowed. Returns the
 * resolved capability on success so the page can read quota usage etc.
 */
export async function requireCapability(
  capability: CapabilityKey,
  options: RequireOptions = {}
): Promise<ResolvedCapability> {
  const resolved = await resolveCapability(capability, {
    branchId: options.branchId,
  });

  if (!resolved || !resolved.allowed) {
    const target =
      options.redirectTo ??
      `/settings/billing?required=${encodeURIComponent(capability)}`;
    redirect(target);
  }
  return resolved;
}

/**
 * Server-action variant. Returns a discriminated result instead of
 * redirecting so action handlers can include the failure reason in
 * their response payload.
 */
export async function assertCapability(
  capability: CapabilityKey,
  options: RequireOptions = {}
): Promise<
  | { ok: true; capability: ResolvedCapability }
  | {
      ok: false;
      error: string;
      code: "no_branch" | "denied";
      capability: ResolvedCapability | null;
    }
> {
  const resolved = await resolveCapability(capability, {
    branchId: options.branchId,
  });

  if (!resolved) {
    return {
      ok: false,
      code: "no_branch",
      error: "No active branch, capability cannot be resolved",
      capability: null,
    };
  }
  if (!resolved.allowed) {
    return {
      ok: false,
      code: "denied",
      error: `Your current plan doesn't include ${capability}.`,
      capability: resolved,
    };
  }
  return { ok: true, capability: resolved };
}

/**
 * Atomic quota consumption. Wraps the `consume_quota()` SQL function:
 *
 *   - Increments usage and checks against the limit in one statement.
 *   - On overage, the SQL function raises (insufficient_privilege),
 *     the transaction rolls back, and we surface a typed
 *     QuotaExceededError so the caller can show a friendly message.
 *   - On success, returns the post-increment ResolvedCapability so the
 *     UI can immediately update remaining/over_limit indicators.
 *
 * Should be called from the SAME server action that performs the work
 * the quota gates (e.g. inside the transaction that creates the
 * invoice). Calling it before the work means double-charging on retry;
 * calling it after means the work persists past the limit.
 */
export async function consumeQuota(
  capability: CapabilityKey,
  amount = 1,
  options: RequireOptions = {}
): Promise<ResolvedCapability> {
  const branchId = await pickResolutionBranch(options.branchId);
  if (!branchId) {
    throw new QuotaExceededError(capability, null, null, false, "no_branch");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("consume_quota", {
    p_branch_id: branchId,
    p_capability_key: capability,
    p_amount: amount,
  });

  if (error) {
    if (error.message.includes("quota_exceeded")) {
      // Hint payload (when present) carries used/limit for friendlier UX.
      const hint = parseHint(error.hint);
      throw new QuotaExceededError(
        capability,
        hint?.used ?? null,
        hint?.limit ?? null,
        Boolean(hint?.in_grace),
        error
      );
    }
    throw new Error(
      `consume_quota(${capability}, ${amount}) failed: ${error.message}`
    );
  }
  return data as ResolvedCapability;
}

function parseHint(
  hint: string | null | undefined
): { used: number; limit: number; in_grace: boolean } | null {
  if (!hint) return null;
  try {
    const parsed = JSON.parse(hint);
    return {
      used: typeof parsed.used === "number" ? parsed.used : Number(parsed.used),
      limit:
        typeof parsed.limit === "number" ? parsed.limit : Number(parsed.limit),
      in_grace: Boolean(parsed.in_grace),
    };
  } catch {
    return null;
  }
}

/**
 * Throw-style guard for places where the discriminated result of
 * `assertCapability` is awkward (deeply-nested utility code).
 */
export async function ensureCapability(
  capability: CapabilityKey,
  options: RequireOptions = {}
): Promise<ResolvedCapability> {
  const result = await assertCapability(capability, options);
  if (!result.ok) {
    throw new CapabilityDeniedError(capability, result.capability);
  }
  return result.capability;
}

/**
 * Lifetime-quota check.
 *
 * For quotas that represent a *snapshot count* (active branches, active
 * products, active staff) rather than a rolling monthly counter, use this
 * instead of `consumeQuota`. The caller passes the current row count for
 * the relevant table (which is also the source of truth) and we compare
 * against the resolved limit. No DB writes — counts are recomputed on
 * read so soft-deletes and deactivations decrement automatically.
 *
 * `additional` is how many new rows the caller is about to insert
 * (default 1). The check verifies `currentCount + additional <= limit`.
 *
 * Why not use consume_quota for these?
 *   consume_quota maintains a strictly-monotonic counter per period.
 *   Lifetime "active count" needs to drop when rows are deactivated,
 *   which a monotonic counter can't model without coupled triggers
 *   on every source table. Counting on read is simpler and accurate.
 */
export async function checkLifetimeQuota(
  capability: CapabilityKey,
  currentCount: number,
  additional: number = 1,
  options: RequireOptions = {}
): Promise<ResolvedCapability> {
  if (additional < 0) {
    throw new Error("checkLifetimeQuota: additional must be >= 0");
  }

  const resolved = await resolveCapability(capability, {
    branchId: options.branchId,
  });

  if (!resolved) {
    throw new QuotaExceededError(capability, null, null, false, "no_branch");
  }
  if (resolved.type !== "quota") {
    throw new Error(
      `checkLifetimeQuota: ${capability} is not a quota capability (type=${resolved.type})`
    );
  }

  const limit = asQuotaLimit(resolved); // Infinity for unlimited (-1)
  const projected = currentCount + additional;

  if (limit !== Number.POSITIVE_INFINITY && projected > limit) {
    throw new QuotaExceededError(
      capability,
      currentCount,
      limit,
      resolved.in_grace
    );
  }
  return resolved;
}
