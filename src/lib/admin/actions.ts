"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { requirePlatformAdmin } from "./guard";
import type { CapabilityType, QuotaPeriod } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

/**
 * Admin server actions.
 *
 * Every action runs requirePlatformAdmin() up front (defense-in-depth on
 * top of the SQL-side is_platform_admin() checks). Mutations to
 * subscriptions / overrides go through SECURITY DEFINER RPCs so audit
 * + billing_event rows are emitted atomically with the change.
 *
 * Result type is a discriminated union so forms can surface errors.
 */

export type AdminActionResult<T = void> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string };

// ─── Subscriptions ──────────────────────────────────────────────────────────

export async function adminSetOrgPlanAction(
  orgId: string,
  planId: string,
  reason: string | null
): Promise<AdminActionResult<{ subscriptionId: string }>> {
  const { supabase } = await requirePlatformAdmin();

  const { data, error } = await supabase.rpc("admin_set_subscription_plan", {
    p_org_id: orgId,
    p_plan_id: planId,
    p_reason: reason ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/subscriptions"));
  revalidatePath(adminPath(`/subscriptions/${(data as { id: string } | null)?.id ?? ""}`));
  // The org list shows plan + sub status, and the RPC creates a subscription
  // when the org had none — so this call can change what that list renders
  // and whether the gateway page still applies.
  revalidatePath(adminPath("/organisations"));
  revalidatePath(adminPath(`/organisations/${orgId}`));
  return {
    ok: true,
    message: "Plan updated",
    data: { subscriptionId: (data as { id: string }).id },
  };
}

export async function adminTransitionSubscriptionAction(
  subscriptionId: string,
  newStatus: string,
  reason: string | null
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  const { error } = await supabase.rpc("admin_transition_subscription", {
    p_subscription_id: subscriptionId,
    p_new_status: newStatus,
    p_reason: reason ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath(`/subscriptions/${subscriptionId}`));
  return { ok: true, message: `Status set to ${newStatus}` };
}

// ─── Branch plan overrides ──────────────────────────────────────────────────

export async function adminSetBranchPlanAction(
  branchId: string,
  planId: string,
  reason: string | null
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  const { error } = await supabase.rpc("admin_set_branch_plan", {
    p_branch_id: branchId,
    p_plan_id: planId,
    p_reason: reason ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/subscriptions"));
  return { ok: true, message: "Branch plan override applied" };
}

export async function adminClearBranchPlanAction(
  branchId: string,
  reason: string | null
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  const { error } = await supabase.rpc("admin_clear_branch_plan", {
    p_branch_id: branchId,
    p_reason: reason ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/subscriptions"));
  return { ok: true, message: "Branch returned to org plan" };
}

// ─── Capability overrides ───────────────────────────────────────────────────

export type GrantOverrideInput = {
  orgId: string;
  branchId: string | null;
  capabilityKey: string;
  /** raw JSON string — admin UI passes the user-typed value verbatim */
  valueJson: string;
  reason: string;
  expiresAt: string | null;
};

export async function adminGrantOverrideAction(
  input: GrantOverrideInput
): Promise<AdminActionResult<{ overrideId: string }>> {
  const { supabase } = await requirePlatformAdmin();

  let value: unknown;
  try {
    value = JSON.parse(input.valueJson);
  } catch {
    return {
      ok: false,
      error: `Value must be valid JSON. Examples: true, false, 5, -1, "phone"`,
    };
  }

  if (!input.reason?.trim()) {
    return { ok: false, error: "Reason is required" };
  }

  const { data, error } = await supabase.rpc("admin_grant_override", {
    p_org_id: input.orgId,
    p_branch_id: input.branchId,
    p_capability_key: input.capabilityKey,
    p_value: value,
    p_reason: input.reason.trim(),
    p_expires_at: input.expiresAt,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/overrides"));
  return {
    ok: true,
    message: "Override granted",
    data: { overrideId: (data as { id: string }).id },
  };
}

export async function adminRevokeOverrideAction(
  overrideId: string,
  reason: string | null
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  const { error } = await supabase.rpc("admin_revoke_override", {
    p_override_id: overrideId,
    p_reason: reason ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/overrides"));
  return { ok: true, message: "Override revoked" };
}

// ─── Plan / capability matrix ───────────────────────────────────────────────
// Direct table writes (gated by RLS admin_write policies). The audit log
// for catalog edits is best added later via triggers; for now these actions
// stand alone.

export async function adminUpsertPlanCapabilityAction(
  planId: string,
  capabilityKey: string,
  valueJson: string
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  let value: unknown;
  try {
    value = JSON.parse(valueJson);
  } catch {
    return { ok: false, error: "Value must be valid JSON" };
  }

  const { error } = await supabase
    .from("plan_capabilities")
    .upsert({ plan_id: planId, capability_key: capabilityKey, value });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/plans"));
  return { ok: true, message: "Plan capability updated" };
}

export async function adminDeletePlanCapabilityAction(
  planId: string,
  capabilityKey: string
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  const { error } = await supabase
    .from("plan_capabilities")
    .delete()
    .eq("plan_id", planId)
    .eq("capability_key", capabilityKey);
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/plans"));
  return { ok: true, message: "Removed from plan" };
}

// ─── Plan CRUD ──────────────────────────────────────────────────────────────

export async function adminCreatePlanAction(input: {
  code: string;
  label: string;
  description: string | null;
  monthly_price_cents: number | null;
  yearly_price_cents: number | null;
  currency: string;
  is_public: boolean;
  sort_order: number;
}): Promise<AdminActionResult<{ planId: string }>> {
  const { supabase } = await requirePlatformAdmin();

  if (!/^[a-z0-9_-]+$/.test(input.code)) {
    return {
      ok: false,
      error: "Plan code must be lowercase alphanumeric (with - or _)",
    };
  }

  const { data, error } = await supabase
    .from("plans")
    // trial_days is forced to 0 — StorePilot does not offer trials.
    .insert({ ...input, is_active: true, trial_days: 0 })
    .select("id")
    .single();
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/plans"));
  return {
    ok: true,
    message: "Plan created",
    data: { planId: (data as { id: string }).id },
  };
}

export async function adminUpdatePlanAction(
  planId: string,
  patch: Partial<{
    label: string;
    description: string | null;
    monthly_price_cents: number | null;
    yearly_price_cents: number | null;
    currency: string;
    is_public: boolean;
    is_active: boolean;
    sort_order: number;
  }>
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  const { error } = await supabase.from("plans").update(patch).eq("id", planId);
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/plans"));
  return { ok: true, message: "Plan updated" };
}

// ─── Capability CRUD ────────────────────────────────────────────────────────

export async function adminCreateCapabilityAction(input: {
  key: string;
  label: string;
  description: string | null;
  type: CapabilityType;
  category: string | null;
  default_value: string;
  quota_period: QuotaPeriod | null;
  quota_unit: string | null;
  scope: "org" | "branch";
}): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  if (!/^[a-z0-9._-]+$/.test(input.key)) {
    return {
      ok: false,
      error: "Capability key must be lowercase letters, digits, dot, underscore, or dash",
    };
  }
  let parsedDefault: unknown;
  try {
    parsedDefault = JSON.parse(input.default_value);
  } catch {
    return { ok: false, error: "Default value must be valid JSON" };
  }

  const { error } = await supabase.from("capabilities").insert({
    key: input.key,
    label: input.label,
    description: input.description,
    type: input.type,
    category: input.category,
    default_value: parsedDefault,
    quota_period: input.quota_period,
    quota_unit: input.quota_unit,
    scope: input.scope,
    is_active: true,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/capabilities"));
  return { ok: true, message: "Capability created" };
}

export async function adminUpdateCapabilityAction(
  key: string,
  patch: Partial<{
    label: string;
    description: string | null;
    category: string | null;
    is_active: boolean;
    is_beta: boolean;
    sort_order: number;
  }>
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  const { error } = await supabase
    .from("capabilities")
    .update(patch)
    .eq("key", key);
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/capabilities"));
  return { ok: true, message: "Capability updated" };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

export async function adminLookupCapabilityRequiredKey(
  key: string
): Promise<{ label: string } | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("capabilities")
    .select("label")
    .eq("key", key)
    .maybeSingle();
  return (data as { label: string } | null) ?? null;
}

// ─── Organisation soft-delete / restore (00045) ─────────────────────────────
// Two destructive flows:
//   * adminSoftDeleteOrgAction — marks deleted_at, pauses subscription,
//     deactivates every profile in the org. Reversible for 30 days.
//   * adminRestoreOrgAction — flips deleted_at back to NULL. Subscription
//     and profile reactivation stay explicit (separate actions in a
//     future UI) so admins don't accidentally re-bill someone.
//
// We require the admin to type the org name to confirm — done client-side
// in the dialog. The action itself also validates name match server-side
// so a malicious client can't shortcut the safety.

export async function adminSoftDeleteOrgAction(
  orgId: string,
  reason: string,
  typedConfirmation: string
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  if (!reason?.trim()) {
    return { ok: false, error: "Reason is required." };
  }

  // Verify the typed-confirmation matches the org's name. Done server-side
  // so a tampered client can't bypass.
  const { data: org } = await supabase
    .from("organisations")
    .select("name")
    .eq("id", orgId)
    .maybeSingle();
  if (!org) return { ok: false, error: "Organisation not found." };

  if (typedConfirmation.trim() !== (org as { name: string }).name.trim()) {
    return {
      ok: false,
      error: "Typed name doesn't match the organisation. Type the exact name to confirm.",
    };
  }

  const { error } = await supabase.rpc("admin_soft_delete_org", {
    p_org_id: orgId,
    p_reason: reason.trim(),
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/subscriptions"));
  revalidatePath(adminPath(`/subscriptions/${orgId}`));
  return { ok: true, message: "Organisation soft-deleted. 30 days to restore." };
}

export async function adminRestoreOrgAction(
  orgId: string,
  reason: string | null
): Promise<AdminActionResult> {
  const { supabase } = await requirePlatformAdmin();

  const { error } = await supabase.rpc("admin_restore_org", {
    p_org_id: orgId,
    p_reason: reason?.trim() || null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/subscriptions"));
  revalidatePath(adminPath(`/subscriptions/${orgId}`));
  return { ok: true, message: "Organisation restored." };
}

export async function adminPurgeDeletedOrgsAction(
  graceDays: number = 30
): Promise<AdminActionResult<{ purged: number }>> {
  const { supabase } = await requirePlatformAdmin();

  const { data, error } = await supabase.rpc("admin_purge_deleted_orgs", {
    p_grace_days: graceDays,
    p_limit: 100,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath(adminPath("/subscriptions"));
  const purged = (data as number | null) ?? 0;
  return {
    ok: true,
    data: { purged },
    message: `Permanently deleted ${purged} organisation${purged === 1 ? "" : "s"}.`,
  };
}

// ─── Preview what `adminDeleteUserAction` will actually delete ──────────────
//
// Run before the destructive action so the operator sees the blast radius
// in concrete numbers instead of guessing. Same auth + lookup gates as
// the real action, but no mutations.

export type UserDeletionPreview =
  | { kind: "platform_admin" }
  | { kind: "orphan"; email: string }
  | {
      kind: "tenant";
      email: string;
      orgName: string;
      authUsersToDelete: number;
      adminsPreserved: number;
      counts: Record<string, number>;
    };

const PREVIEW_TABLES = [
  "profiles",
  "branches",
  "categories",
  "custom_roles",
  "products",
  "customers",
  "orders",
  "payments",
  "invoices",
  "shifts",
  "cash_movements",
  "stock_adjustments",
  "inventory",
  "inventory_batches",
  "suppliers",
  "purchase_orders",
  "transfer_orders",
  "stock_takes",
  "loyalty_ledger",
  "audit_logs",
  "promotions",
  "production_recipes",
  "production_batches",
  "time_clock_entries",
  "subscriptions",
  "pos_device_sessions",
  "profile_branches",
] as const;

export async function previewUserDeletionAction(
  userId: string
): Promise<AdminActionResult<UserDeletionPreview>> {
  await requirePlatformAdmin();
  const admin = createAdminClient();

  // Platform admin? → nothing to delete via this path
  const { data: pa } = await admin
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (pa) return { ok: true, data: { kind: "platform_admin" } };

  const { data: lookupData, error: lookupErr } =
    await admin.auth.admin.getUserById(userId);
  if (lookupErr || !lookupData?.user) {
    return { ok: false, error: "User not found." };
  }
  const email = lookupData.user.email ?? "(unknown)";

  const { data: profile } = await admin
    .from("profiles")
    .select("org_id")
    .eq("id", userId)
    .maybeSingle();
  const orgId = (profile as { org_id: string } | null)?.org_id ?? null;

  if (!orgId) {
    return { ok: true, data: { kind: "orphan", email } };
  }

  // Org name + every table count in parallel — keeps the preview snappy
  // even when the tenant has tens of thousands of rows.
  const orgPromise = admin
    .from("organisations")
    .select("name")
    .eq("id", orgId)
    .maybeSingle();

  const countPromises = PREVIEW_TABLES.map((t) =>
    admin.from(t).select("*", { count: "exact", head: true }).eq("org_id", orgId)
  );

  // Independent: figure out which of the tenant's profiles are platform
  // admins (auth-user-side delete loop will skip them).
  const tenantProfilesPromise = admin
    .from("profiles")
    .select("id")
    .eq("org_id", orgId);

  const [orgResult, tenantProfilesResult, ...countResults] = await Promise.all([
    orgPromise,
    tenantProfilesPromise,
    ...countPromises,
  ]);

  const orgName =
    (orgResult.data as { name: string } | null)?.name ?? "(unknown)";

  const counts: Record<string, number> = {};
  PREVIEW_TABLES.forEach((t, i) => {
    counts[t] = countResults[i].count ?? 0;
  });

  const tenantIds = (tenantProfilesResult.data ?? []).map(
    (p) => (p as { id: string }).id
  );

  let adminsPreserved = 0;
  if (tenantIds.length > 0) {
    const { count } = await admin
      .from("platform_admins")
      .select("user_id", { count: "exact", head: true })
      .in("user_id", tenantIds);
    adminsPreserved = count ?? 0;
  }

  return {
    ok: true,
    data: {
      kind: "tenant",
      email,
      orgName,
      authUsersToDelete: tenantIds.length - adminsPreserved,
      adminsPreserved,
      counts,
    },
  };
}

// ─── Delete an auth user (and cascade their tenant if they own one) ─────────
//
// User-centric variant of hard-delete. Used by /admin/users where the
// admin browses by auth user rather than by organisation.
//
// Three paths depending on the user:
//   * Platform admin   → refuse (use the platform-admin tools instead).
//   * Has a profile    → cascade-nuke the org (which removes all tenant data
//                        + every auth user tied to that tenant in one go).
//   * Orphan auth user → just delete auth.users (no public schema refs to
//                        block it).
//
// Typed-confirmation is the user's email so the admin can't accidentally
// nuke the wrong row by misremembering an org name.

export async function adminDeleteUserAction(
  userId: string,
  reason: string,
  typedEmail: string
): Promise<AdminActionResult<{ scope: "tenant" | "orphan"; authUsersDeleted: number }>> {
  const { supabase, user: actor } = await requirePlatformAdmin();

  if (!reason?.trim()) {
    return { ok: false, error: "Reason is required for audit logging." };
  }

  const admin = createAdminClient();

  // Platform admins live outside the tenant model — never nuke one via this
  // path. The platform-admin tools are the right surface for that.
  const { data: pa } = await admin
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (pa) {
    return {
      ok: false,
      error: "This is a platform admin. Use the platform admin tools to remove them.",
    };
  }

  // Confirm the auth user exists and the typed email matches.
  const { data: lookupData, error: lookupErr } = await admin.auth.admin.getUserById(userId);
  if (lookupErr || !lookupData?.user) {
    return { ok: false, error: "User not found." };
  }
  const authUser = lookupData.user;
  if ((authUser.email ?? "").toLowerCase() !== typedEmail.trim().toLowerCase()) {
    return {
      ok: false,
      error: "Typed email doesn't match. Type the user's exact email to confirm.",
    };
  }

  // Find their tenant — if any.
  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", userId)
    .maybeSingle();
  const orgId = (profile as { org_id: string } | null)?.org_id ?? null;

  if (orgId) {
    // Snapshot every auth user tied to this tenant — they'll all be
    // cleaned up after the org cascade.
    const { data: tenantProfiles } = await supabase
      .from("profiles")
      .select("id")
      .eq("org_id", orgId);
    const tenantAuthIds = (tenantProfiles ?? []).map(
      (p) => (p as { id: string }).id
    );

    console.log(
      `[adminDeleteUserAction] actor=${actor.id} target=${userId} email=${authUser.email} ` +
        `org=${orgId} tenant_users=${tenantAuthIds.length} reason="${reason.trim()}"`
    );

    // Service-role admin client — bypasses RLS so the DELETE actually
    // runs. With the session client, RLS silently strips the row from
    // the delete set and we'd return a false "ok".
    const { error: orgDelErr, count: orgDelCount } = await admin
      .from("organisations")
      .delete({ count: "exact" })
      .eq("id", orgId);
    if (orgDelErr) {
      return {
        ok: false,
        error: friendlyErrorMessage(
          orgDelErr,
          "Couldn't delete the organisation. Please try again."
        ),
      };
    }
    if (!orgDelCount || orgDelCount === 0) {
      return {
        ok: false,
        error:
          "Org delete returned 0 rows. RLS or trigger blocked it. Check server logs.",
      };
    }

    // Now delete the auth.users rows. Skip any tenant user that's also a
    // platform admin so we don't lock anyone out as a side effect.
    let authUsersDeleted = 0;
    for (const id of tenantAuthIds) {
      const { data: paCheck } = await admin
        .from("platform_admins")
        .select("user_id")
        .eq("user_id", id)
        .maybeSingle();
      if (paCheck) continue;
      const { error: delErr } = await admin.auth.admin.deleteUser(id);
      if (delErr) {
        console.error("[adminDeleteUserAction] auth deleteUser failed:", id, delErr);
        continue;
      }
      authUsersDeleted++;
    }

    revalidatePath(adminPath("/users"));
    revalidatePath(adminPath("/organisations"));
    revalidatePath(adminPath("/subscriptions"));
    return {
      ok: true,
      data: { scope: "tenant", authUsersDeleted },
      message: `Deleted ${authUser.email} and their organisation. ${authUsersDeleted} auth user${
        authUsersDeleted === 1 ? "" : "s"
      } removed in total.`,
    };
  }

  // Orphan path — no profile, no org. Just nuke the auth row.
  console.log(
    `[adminDeleteUserAction] actor=${actor.id} target=${userId} email=${authUser.email} ` +
      `ORPHAN reason="${reason.trim()}"`
  );
  const { error: orphanDelErr } = await admin.auth.admin.deleteUser(userId);
  if (orphanDelErr) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        orphanDelErr,
        "Couldn't delete this user's sign-in account. Please try again."
      ),
    };
  }

  revalidatePath(adminPath("/users"));
  return {
    ok: true,
    data: { scope: "orphan", authUsersDeleted: 1 },
    message: `Deleted orphan auth user ${authUser.email}.`,
  };
}

// ─── Preview what `adminHardDeleteOrgAction` will actually delete ──────────
//
// Org-centric variant of previewUserDeletionAction. Same data shape so
// the shared DeletionPreviewBlock component can render both.

export async function previewOrgDeletionAction(
  orgId: string
): Promise<AdminActionResult<UserDeletionPreview>> {
  await requirePlatformAdmin();
  const admin = createAdminClient();

  const { data: org } = await admin
    .from("organisations")
    .select("name")
    .eq("id", orgId)
    .maybeSingle();
  if (!org) return { ok: false, error: "Organisation not found." };
  const orgName = (org as { name: string }).name;

  const countPromises = PREVIEW_TABLES.map((t) =>
    admin.from(t).select("*", { count: "exact", head: true }).eq("org_id", orgId)
  );
  const tenantProfilesPromise = admin
    .from("profiles")
    .select("id")
    .eq("org_id", orgId);

  const [tenantProfilesResult, ...countResults] = await Promise.all([
    tenantProfilesPromise,
    ...countPromises,
  ]);

  const counts: Record<string, number> = {};
  PREVIEW_TABLES.forEach((t, i) => {
    counts[t] = countResults[i].count ?? 0;
  });

  const tenantIds = (tenantProfilesResult.data ?? []).map(
    (p) => (p as { id: string }).id
  );

  let adminsPreserved = 0;
  if (tenantIds.length > 0) {
    const { count } = await admin
      .from("platform_admins")
      .select("user_id", { count: "exact", head: true })
      .in("user_id", tenantIds);
    adminsPreserved = count ?? 0;
  }

  return {
    ok: true,
    data: {
      kind: "tenant",
      // No specific user being deleted — use the org name as the email field.
      email: "",
      orgName,
      authUsersToDelete: tenantIds.length - adminsPreserved,
      adminsPreserved,
      counts,
    },
  };
}

// ─── Hard delete (immediate, irreversible) ──────────────────────────────────
//
// Skips the 30-day grace window. Cascades through every tenant-scoped
// table via the existing organisations.id FKs, then deletes the orphaned
// auth.users rows so emails can be reused. Platform admins among the
// tenant's profiles are preserved — their identity lives outside the
// tenant data and we don't want to nuke a platform admin by accident.
//
// Use cases:
//   * Dev cleanup of test tenants
//   * Compliance: GDPR right-to-erasure when a customer demands immediate
//     hard delete instead of the standard 30-day soft-delete window
//   * Cleanup of stuck signups (auth user exists but tenant is broken)

export async function adminHardDeleteOrgAction(
  orgId: string,
  reason: string,
  typedConfirmation: string
): Promise<AdminActionResult<{ authUsersDeleted: number; adminsPreserved: number }>> {
  const { supabase, user: actor } = await requirePlatformAdmin();

  if (!reason?.trim()) {
    return { ok: false, error: "Reason is required for audit logging." };
  }

  const { data: org } = await supabase
    .from("organisations")
    .select("name")
    .eq("id", orgId)
    .maybeSingle();
  if (!org) return { ok: false, error: "Organisation not found." };

  const orgName = (org as { name: string }).name;
  if (typedConfirmation.trim() !== orgName.trim()) {
    return {
      ok: false,
      error: "Typed name doesn't match. Type the exact name to confirm.",
    };
  }

  // Snapshot the auth.users.ids for everyone on this tenant BEFORE we
  // drop the org — once profiles cascade away there's no way to find
  // them again.
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id")
    .eq("org_id", orgId);
  const authUserIds = (profiles ?? []).map((p) => (p as { id: string }).id);

  // Snapshot for the server-log audit line. Once the org is gone we won't
  // be able to reconstruct it.
  console.log(
    `[adminHardDeleteOrgAction] actor=${actor.id} org=${orgId} name="${orgName}" ` +
      `tenant_users=${authUserIds.length} reason="${reason.trim()}"`
  );

  // Cascade rip-out: profiles, branches, orders, products, customers,
  // subscriptions, shifts, inventory — every row whose chain of FKs
  // reaches this org via ON DELETE CASCADE.
  //
  // CRITICAL: routes through the service-role admin client to bypass RLS
  // on `organisations`. With the session client, the DELETE would silently
  // return 0 rows when no platform-admin DELETE policy exists, and the
  // action would appear to succeed while the org row stayed put.
  const admin = createAdminClient();
  const { error: deleteErr, count } = await admin
    .from("organisations")
    .delete({ count: "exact" })
    .eq("id", orgId);
  if (deleteErr) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        deleteErr,
        "Couldn't delete the organisation. Please try again."
      ),
    };
  }
  if (!count || count === 0) {
    return {
      ok: false,
      error: "Org delete returned 0 rows. RLS or trigger blocked it. Check server logs.",
    };
  }

  // Clean up the auth.users rows. Skip platform admins so we don't
  // accidentally lock anyone out — their profiles may have been pinned
  // to this tenant during onboarding but they shouldn't be deleted as a
  // side-effect of tenant nuking.
  let authUsersDeleted = 0;
  let adminsPreserved = 0;

  for (const userId of authUserIds) {
    const { data: pa } = await admin
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (pa) {
      adminsPreserved++;
      continue;
    }
    const { error: delErr } = await admin.auth.admin.deleteUser(userId);
    if (delErr) {
      console.error(
        "[adminHardDeleteOrgAction] auth.deleteUser failed:",
        userId,
        delErr
      );
      continue;
    }
    authUsersDeleted++;
  }

  revalidatePath(adminPath("/organisations"));
  revalidatePath(adminPath("/subscriptions"));

  const parts = [
    `Hard-deleted "${orgName}".`,
    `${authUsersDeleted} auth user${authUsersDeleted === 1 ? "" : "s"} removed.`,
  ];
  if (adminsPreserved) {
    parts.push(
      `${adminsPreserved} platform admin${adminsPreserved === 1 ? "" : "s"} preserved.`
    );
  }

  return {
    ok: true,
    data: { authUsersDeleted, adminsPreserved },
    message: parts.join(" "),
  };
}
