import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth/session";
import type { CapabilityKey } from "./keys";
import type { ResolvedCapability, ResolvedCapabilityMap } from "./types";

/**
 * Server-side capability resolver.
 *
 * Wraps the SQL `resolve_capability()` / `resolve_capabilities()` RPC
 * calls with React.cache so a single render pass that asks for the same
 * (branch, capability) pair multiple times only pays for one round-trip.
 *
 * All callers should go through here — even the admin UI. The SQL
 * function is the single source of truth for entitlement resolution
 * (see migrations 00035).
 */

interface ResolveOptions {
  /** Override the branch context. Defaults to the current session's branch. */
  branchId?: string;
}

/**
 * Resolve a single capability for a specific branch. Cheap (~1 RPC),
 * memoized per-render via React.cache.
 */
export const resolveCapabilityForBranch = cache(
  async (branchId: string, capability: CapabilityKey): Promise<ResolvedCapability> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("resolve_capability", {
      p_branch_id: branchId,
      p_capability_key: capability,
    });
    if (error) {
      throw new Error(
        `resolve_capability(${branchId}, ${capability}) failed: ${error.message}`
      );
    }
    return data as ResolvedCapability;
  }
);

/**
 * Resolve every active capability for a branch, returned as a key→record map.
 * Used to warm a per-branch cache (e.g. on dashboard layout) so subsequent
 * sync resolution calls are zero-cost.
 */
export const resolveCapabilitiesForBranch = cache(
  async (branchId: string): Promise<ResolvedCapabilityMap> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("resolve_capabilities", {
      p_branch_id: branchId,
    });
    if (error) {
      throw new Error(
        `resolve_capabilities(${branchId}) failed: ${error.message}`
      );
    }
    return (data as ResolvedCapabilityMap | null) ?? {};
  }
);

/**
 * Pick a branch to evaluate capabilities against. Order:
 *   1. Explicit override
 *   2. The user's currently-selected branch from session
 *   3. The first branch in the org (deterministic by created_at)
 *
 * Returns null when the org has no branches at all — caller decides
 * how to handle that (most call sites should treat it as "no
 * entitlements" since you can't transact without a branch).
 */
export async function pickResolutionBranch(
  override?: string
): Promise<string | null> {
  if (override) return override;
  const session = await getSessionContext();
  if (session.branch?.id) return session.branch.id;

  if (!session.organisation?.id) return null;

  const supabase = await createClient();
  const { data } = await supabase
    .from("branches")
    .select("id")
    .eq("org_id", session.organisation.id)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  return data?.id ?? null;
}

/**
 * Resolve a capability against the *current* request's branch context.
 * Convenience wrapper for the 90% case where the caller is a dashboard
 * page or server action operating on the user's active branch.
 */
export async function resolveCapability(
  capability: CapabilityKey,
  options: ResolveOptions = {}
): Promise<ResolvedCapability | null> {
  const branchId = await pickResolutionBranch(options.branchId);
  if (!branchId) return null;
  return resolveCapabilityForBranch(branchId, capability);
}

/**
 * Resolve every active capability for the current request. Returns null
 * when there is no resolvable branch context (no auth / no branches).
 */
export async function resolveCapabilities(
  options: ResolveOptions = {}
): Promise<ResolvedCapabilityMap | null> {
  const branchId = await pickResolutionBranch(options.branchId);
  if (!branchId) return null;
  return resolveCapabilitiesForBranch(branchId);
}

/**
 * Convenience predicate for the (very common) "is this boolean cap on?" case.
 * Returns false when no branch context exists — fail closed.
 */
export async function isCapabilityAllowed(
  capability: CapabilityKey,
  options: ResolveOptions = {}
): Promise<boolean> {
  const resolved = await resolveCapability(capability, options);
  return Boolean(resolved?.allowed);
}
