import "server-only";
import { createClient } from "@/lib/supabase/server";
import { resolveCapabilitiesForBranch } from "@/lib/capabilities/resolver";
import type {
  Subscription,
  Plan,
  PlanCapability,
  Capability,
  Branch,
  BranchSubscription,
  CapabilityOverride,
} from "@/types/database";
import type { ResolvedCapabilityMap } from "@/lib/capabilities/types";

/**
 * Aggregate snapshot consumed by the customer billing page.
 *
 * Server-side single-fetch: load every row the page needs in one
 * round-trip-burst, then thread the data into client components. The
 * subscription is resolved against the user's *primary* branch, which
 * gives us the right "effective entitlements" — branch overrides take
 * precedence over the org plan.
 *
 * Returns null when the user has no org or no subscription — the
 * billing page renders a friendlier "no subscription" state in that case.
 */
export interface BillingSnapshot {
  subscription: Subscription;
  plan: Plan | null;
  allPlans: Plan[];
  /** Catalog rows for every active capability — used to label & order. */
  capabilities: Capability[];
  /** Plan ↔ capability matrix for *all* plans, used by the comparison grid. */
  planCapabilities: PlanCapability[];
  /** Resolved entitlements for the org's primary branch. */
  resolved: ResolvedCapabilityMap;
  /** Branches in this org + sparse override rows. */
  branches: Branch[];
  branchSubscriptions: BranchSubscription[];
  /** Active capability overrides applied to this org. */
  overrides: CapabilityOverride[];
}

export async function loadBillingSnapshot(
  orgId: string
): Promise<BillingSnapshot | null> {
  const supabase = await createClient();

  // Pre-step: rotate billing period if it has passed. The resolver also
  // calls this transparently, but a dedicated call here keeps the
  // subscription row fresh for the period_start/end we display.
  await supabase.rpc("ensure_subscription_period", { p_org_id: orgId });

  const [
    { data: subRow },
    { data: planList },
    { data: capList },
    { data: matrix },
    { data: branchList },
    { data: branchSubList },
    { data: overrideList },
  ] = await Promise.all([
    supabase.from("subscriptions").select("*").eq("org_id", orgId).maybeSingle(),
    supabase
      .from("plans")
      .select("*")
      .eq("is_active", true)
      .eq("is_public", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("capabilities")
      .select("*")
      .eq("is_active", true)
      .order("category", { ascending: true })
      .order("sort_order", { ascending: true }),
    supabase.from("plan_capabilities").select("*"),
    supabase
      .from("branches")
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("created_at", { ascending: true }),
    supabase
      .from("branch_subscriptions")
      .select("*")
      .eq("org_id", orgId),
    supabase
      .from("capability_overrides")
      .select("*")
      .eq("org_id", orgId)
      .is("revoked_at", null)
      .order("granted_at", { ascending: false }),
  ]);

  const subscription = subRow as Subscription | null;
  if (!subscription) return null;

  const plans = (planList as Plan[] | null) ?? [];
  const plan = plans.find((p) => p.id === subscription.plan_id) ?? null;
  const branches = (branchList as Branch[] | null) ?? [];

  // Resolve capabilities against the first branch (or skip if there are
  // none yet — the dashboard layout requires at least one branch in
  // practice, so the empty case is rare). For org-scoped capabilities
  // any branch yields the same answer; for branch-scoped, the picker
  // would let the user switch which branch they're inspecting.
  let resolved: ResolvedCapabilityMap = {};
  if (branches[0]) {
    resolved = await resolveCapabilitiesForBranch(branches[0].id);
  }

  return {
    subscription,
    plan,
    allPlans: plans,
    capabilities: (capList as Capability[] | null) ?? [],
    planCapabilities: (matrix as PlanCapability[] | null) ?? [],
    resolved,
    branches,
    branchSubscriptions: (branchSubList as BranchSubscription[] | null) ?? [],
    overrides: (overrideList as CapabilityOverride[] | null) ?? [],
  };
}
