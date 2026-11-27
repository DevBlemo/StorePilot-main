"use client";

import { useMemo } from "react";
import {
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type {
  ResolvedCapability,
  ResolvedCapabilityMap,
} from "./types";
import type { CapabilityKey } from "./keys";
import { asBoolean, asEnum, asQuotaLimit } from "./types";

/**
 * Client-side capability hooks.
 *
 * Backed by the same `resolve_capability()` SQL function the server uses,
 * exposed to the browser through Supabase RPC. Both functions are
 * SECURITY DEFINER + filtered by RLS-on-branches, so client invocations
 * are tenant-safe.
 *
 * Cache strategy
 * ──────────────
 *   - Query keys are namespaced by branchId so the cache rolls when the
 *     user switches branches.
 *   - The "all capabilities" query primes individual capability queries
 *     (placeholderData via useCapability), so a dashboard layout that
 *     loads `useCapabilities()` once makes every `useCapability(key)`
 *     instant.
 *   - staleTime is 60s — entitlements don't churn, and the
 *     CapabilityRefresher in src/components/ surfaces invalidation when
 *     billing events fire (added in a later phase).
 */

export const capabilityKeys = {
  all: ["capabilities"] as const,
  byBranch: (branchId: string) => [...capabilityKeys.all, branchId] as const,
  one: (branchId: string, key: string) =>
    [...capabilityKeys.byBranch(branchId), "one", key] as const,
  bulk: (branchId: string) =>
    [...capabilityKeys.byBranch(branchId), "bulk"] as const,
};

const DEFAULT_STALE_TIME_MS = 60_000;

/**
 * Resolve every active capability for the current branch in one round-trip.
 * Use this in layouts that gate multiple features — downstream
 * `useCapability(key)` calls will read from this query's cache.
 */
export function useCapabilities(
  branchId?: string
): UseQueryResult<ResolvedCapabilityMap | null> {
  const supabase = useSupabase();
  const currentBranchId = useAuthStore((s) => s.currentBranch?.id);
  const effectiveBranchId = branchId ?? currentBranchId ?? null;

  return useQuery({
    queryKey: effectiveBranchId
      ? capabilityKeys.bulk(effectiveBranchId)
      : [...capabilityKeys.all, "no-branch", "bulk"],
    enabled: Boolean(effectiveBranchId),
    staleTime: DEFAULT_STALE_TIME_MS,
    queryFn: async () => {
      if (!effectiveBranchId) return null;
      const { data, error } = await supabase.rpc("resolve_capabilities", {
        p_branch_id: effectiveBranchId,
      });
      if (error) {
        throw new Error(friendlyErrorMessage(error));
      }
      return (data as ResolvedCapabilityMap | null) ?? {};
    },
  });
}

/**
 * Resolve a single capability for the current branch. Reads from the
 * bulk-resolve cache when available, falls back to a per-key RPC when
 * the bulk hook hasn't run yet.
 */
export function useCapability(
  capability: CapabilityKey,
  branchId?: string
): UseQueryResult<ResolvedCapability | null> {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const currentBranchId = useAuthStore((s) => s.currentBranch?.id);
  const effectiveBranchId = branchId ?? currentBranchId ?? null;

  return useQuery({
    queryKey: effectiveBranchId
      ? capabilityKeys.one(effectiveBranchId, capability)
      : [...capabilityKeys.all, "no-branch", capability],
    enabled: Boolean(effectiveBranchId),
    staleTime: DEFAULT_STALE_TIME_MS,
    placeholderData: () => {
      if (!effectiveBranchId) return undefined;
      const bulk = queryClient.getQueryData<ResolvedCapabilityMap>(
        capabilityKeys.bulk(effectiveBranchId)
      );
      return bulk?.[capability] ?? undefined;
    },
    queryFn: async () => {
      if (!effectiveBranchId) return null;
      const { data, error } = await supabase.rpc("resolve_capability", {
        p_branch_id: effectiveBranchId,
        p_capability_key: capability,
      });
      if (error) {
        throw new Error(friendlyErrorMessage(error));
      }
      return data as ResolvedCapability;
    },
  });
}

/**
 * Lightweight helpers — read the underlying value with the right type
 * coercion. Each returns the *idle* state ({allowed:false, ...}) before
 * the query lands, so call-sites can render without a loading branch.
 */

export function useCapabilityAllowed(capability: CapabilityKey): boolean {
  const { data } = useCapability(capability);
  return useMemo(() => (data ? asBoolean(data) : false), [data]);
}

export function useCapabilityQuota(capability: CapabilityKey): {
  used: number;
  limit: number;
  remaining: number | null;
  unlimited: boolean;
  over_limit: boolean;
} | null {
  const { data } = useCapability(capability);
  return useMemo(() => {
    if (!data || data.type !== "quota") return null;
    if (!data.usage) {
      return {
        used: 0,
        limit: asQuotaLimit(data) === Number.POSITIVE_INFINITY ? -1 : asQuotaLimit(data),
        remaining: asQuotaLimit(data) === Number.POSITIVE_INFINITY ? null : asQuotaLimit(data),
        unlimited: asQuotaLimit(data) === Number.POSITIVE_INFINITY,
        over_limit: false,
      };
    }
    return data.usage;
  }, [data]);
}

export function useCapabilityEnum(capability: CapabilityKey): string | null {
  const { data } = useCapability(capability);
  return useMemo(() => (data ? asEnum(data) : null), [data]);
}

/**
 * Manual cache invalidation. Call after a billing-state mutation (plan
 * change, override grant, quota consumption) so the next render reflects
 * fresh entitlements. The bulk + per-key queries share the byBranch
 * prefix so a single invalidation flushes both.
 */
export function useInvalidateCapabilities() {
  const queryClient = useQueryClient();
  return (branchId?: string) => {
    if (branchId) {
      queryClient.invalidateQueries({ queryKey: capabilityKeys.byBranch(branchId) });
    } else {
      queryClient.invalidateQueries({ queryKey: capabilityKeys.all });
    }
  };
}
