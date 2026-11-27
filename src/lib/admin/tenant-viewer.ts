import "server-only";
import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The preamble every tenant-data viewer needs.
 *
 * Each viewer is addressed by *subscription* id but reads by *org* id, and
 * none of them may show a row until the admin has an open support session
 * pointed at that org. That is three steps repeated identically on every
 * page, and the one that matters — the session check — is the one that would
 * be quietest if a new page forgot it. Centralising it means a viewer cannot
 * be added without it.
 *
 * Read access itself is RLS-enforced (`is_platform_admin()`), so this uses
 * the admin's own client rather than the service role: a viewer can never
 * see more than the policies allow, whatever it asks for.
 */
export type TenantViewerContext = {
  supabase: SupabaseClient;
  subscriptionId: string;
  orgId: string;
  orgName: string;
  orgSlug: string;
  /**
   * False when there is no open support session for this org. Viewers must
   * render their placeholder instead of tenant data — looking at a customer's
   * books is an act that gets recorded, not a side effect of navigation.
   */
  sessionActive: boolean;
};

export async function loadTenantViewerContext(
  subscriptionId: string
): Promise<TenantViewerContext> {
  const { supabase } = await requirePlatformAdmin();

  const { data } = await supabase
    .from("subscriptions")
    .select("id, org_id, organisations:org_id (name, slug)")
    .eq("id", subscriptionId)
    .maybeSingle();

  if (!data) notFound();

  // supabase-js types a joined relation as an array even where the FK makes
  // it many-to-one; cast through unknown to assert the runtime shape.
  const sub = data as unknown as {
    id: string;
    org_id: string;
    organisations: { name: string; slug: string } | null;
  };

  const session = await loadActiveSupportSession();

  return {
    supabase,
    subscriptionId: sub.id,
    orgId: sub.org_id,
    orgName: sub.organisations?.name ?? "(unnamed org)",
    orgSlug: sub.organisations?.slug ?? "",
    sessionActive: session?.target_org_id === sub.org_id,
  };
}
