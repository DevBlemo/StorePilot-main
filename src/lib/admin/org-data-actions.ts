"use server";

import { withAdminWrite } from "@/lib/admin/with-admin-write";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
// A "use server" module may export nothing but async functions, so the
// group list and its shapes live next door.
import {
  ORG_DATA_GROUPS,
  type OrgDataGroup,
  type OrgDataPreview,
  type OrgDataWipeResult,
} from "@/lib/admin/org-data-groups";

/**
 * Clearing a tenant's data without deleting the tenant.
 * ─────────────────────────────────────────────────────────────────────────────
 * A thin pass-through to the RPCs. Every rule that matters — which tables a
 * group covers, that clearing the catalogue must also clear sales and stock,
 * the typed-name confirmation, the audit row — lives in Postgres, because the
 * whole point is that the work happens in one transaction. Re-implementing
 * any of it here would give two answers that could disagree.
 *
 * The tier split is deliberate: previewing is a read and sits at support tier
 * alongside the rest of the tenant viewer; the wipe itself needs admin.
 */

/**
 * Only the groups the console offers. 'history' (AI conversations) was
 * removed with the AI tables in 00095; the SQL still knows the name, so it
 * is screened out here rather than reaching a branch over dropped tables.
 */
function offeredGroups(groups: OrgDataGroup[]): OrgDataGroup[] {
  const offered = new Set<string>(ORG_DATA_GROUPS.map((g) => g.id));
  return groups.filter((g) => offered.has(g));
}

export async function previewOrgDataWipeAction(input: {
  orgId: string;
  groups: OrgDataGroup[];
}) {
  return withAdminWrite({ orgId: input.orgId, tier: "support" }, async (ctx) => {
    const { data, error } = await ctx.supabase.rpc("admin_org_data_preview", {
      p_org_id: input.orgId,
      p_groups: offeredGroups(input.groups),
    });
    if (error) {
      return { ok: false as const, error: friendlyErrorMessage(error) };
    }
    return { ok: true as const, data: data as OrgDataPreview };
  });
}

export async function wipeOrgDataAction(input: {
  orgId: string;
  groups: OrgDataGroup[];
  /** The org's name, typed back by the operator. Re-checked in the RPC. */
  confirmName: string;
  reason: string;
}) {
  return withAdminWrite({ orgId: input.orgId, tier: "admin" }, async (ctx) => {
    const { data, error } = await ctx.supabase.rpc("admin_wipe_org_data", {
      p_org_id: input.orgId,
      p_groups: offeredGroups(input.groups),
      p_confirm_name: input.confirmName,
      p_reason: input.reason,
    });
    if (error) {
      return { ok: false as const, error: friendlyErrorMessage(error) };
    }
    const result = data as OrgDataWipeResult;
    return {
      ok: true as const,
      data: result,
      message: `Cleared ${result.total_rows.toLocaleString()} rows from ${result.org_name}.`,
    };
  });
}
