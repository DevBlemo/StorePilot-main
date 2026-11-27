import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Plan, PlanCapability, Capability } from "@/types/database";
import {
  formatCapabilityValue,
  type PublicPlan,
  type PublicPlanHighlight,
} from "./public-plans-shared";

export type { PublicPlan, PublicPlanHighlight } from "./public-plans-shared";
export { formatPrice, formatCapabilityValue } from "./public-plans-shared";

/**
 * Data-driven public pricing.
 *
 * Reads the plans + plan_capabilities + capabilities tables and turns them
 * into a marketing-friendly shape — a small feature highlight list per
 * plan, derived from the actual capability matrix. The landing page renders
 * exactly the plans configured in the database; no hardcoded copy.
 *
 * RLS: anon can SELECT public plans / their capability rows (policies added
 * in migration 00054). No service-role needed for the marketing fetch.
 *
 * Wrapped in React.cache so multiple components on the same page share one
 * database round-trip during a server render.
 */
export type PublicPlansResult = {
  plans: PublicPlan[];
  capabilities: Capability[];
  matrix: PlanCapability[];
};

export const loadPublicPlans = cache(async (): Promise<PublicPlansResult> => {
  const supabase = await createClient();

  const [{ data: planRows }, { data: capRows }, { data: matrixRows }] =
    await Promise.all([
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
    ]);

  const plans = (planRows as Plan[] | null) ?? [];
  const capabilities = (capRows as Capability[] | null) ?? [];
  const matrix = (matrixRows as PlanCapability[] | null) ?? [];
  const capByKey = new Map(capabilities.map((c) => [c.key, c]));

  const publicPlans: PublicPlan[] = plans.map((p) => {
    const planMatrix = matrix.filter((m) => m.plan_id === p.id);
    return {
      id: p.id,
      code: p.code,
      label: p.label,
      description: p.description,
      sortOrder: p.sort_order,
      currency: p.currency,
      monthlyPriceCents: p.monthly_price_cents,
      yearlyPriceCents: p.yearly_price_cents,
      metadata: p.metadata,
      highlights: pickHighlights(planMatrix, capByKey),
    };
  });

  return { plans: publicPlans, capabilities, matrix };
});

/**
 * Pick a short marketing highlight list per plan, in the order most users
 * scan a pricing card: limits first, then headline features. We cap the
 * list — the full matrix lives on the dedicated /pricing comparison view.
 */
const HIGHLIGHT_ORDER = [
  "branches.count",
  "tills.count",
  "staff.active",
  "products.count",
  "invoices.monthly",
  "reports.full_export",
  "inventory.branch_transfers",
  "loyalty.program",
  "invoicing.whatsapp_send",
  "production.bom",
  "dining.tables_kds",
  "multi_currency",
  "whitelabel.custom_domain",
  "api.access",
  "support.tier",
];

const MAX_HIGHLIGHTS = 6;

function pickHighlights(
  planMatrix: PlanCapability[],
  capByKey: Map<string, Capability>
): PublicPlanHighlight[] {
  const planMatrixByKey = new Map(
    planMatrix.map((m) => [m.capability_key, m.value])
  );
  const ordered = HIGHLIGHT_ORDER.map((key) => {
    const cap = capByKey.get(key);
    if (!cap) return null;
    const value = planMatrixByKey.get(key);
    if (value === undefined) return null;
    const display = formatCapabilityValue(cap, value);
    if (display === null) return null;
    return {
      capabilityKey: key,
      label: cap.label,
      display,
      emphasized: cap.type !== "boolean" || display === "Yes",
    };
  }).filter((h): h is PublicPlanHighlight => h !== null);

  const filtered = ordered.filter(
    (h) => h.display !== "No" && h.display !== "0"
  );

  return filtered.slice(0, MAX_HIGHLIGHTS);
}

/** Find a public plan by its `code` (e.g. "grow"). */
export async function findPublicPlanByCode(
  code: string
): Promise<PublicPlan | null> {
  const { plans } = await loadPublicPlans();
  return plans.find((p) => p.code === code) ?? null;
}
