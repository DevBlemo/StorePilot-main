"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkLifetimeQuota } from "@/lib/capabilities/enforce";
import { QuotaExceededError } from "@/lib/capabilities/types";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * Branch Server Actions
 * ─────────────────────────────────────────────────────────────────────────────
 * Defense-in-depth:
 *   1. UI hides the controls for non-admin roles.
 *   2. These actions verify the caller's role before mutating.
 *   3. The `branches.count` capability quota gates new-branch creation
 *      against the org's subscription (replaces the old features.max_branches
 *      check that lived on organisations.features jsonb).
 *   4. RLS (migration 00011) also enforces the role check at the DB level.
 * If any single layer is bypassed, the others still block.
 */

// Lowercased — callers normalise before lookup so 'Owner'/'owner'/'OWNER' all match.
const ALLOWED_ROLES = new Set(["owner", "admin", "manager", "super_admin"]);

export type BranchActionResult =
  | { ok: true; id?: string; message?: string }
  | { ok: false; error: string };

async function getAdminContext() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, orgId: null, role: null, ok: false as const };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id, role")
    .eq("id", user.id)
    .maybeSingle();

  const role = (profile?.role as string | undefined) ?? null;
  const orgId = (profile?.org_id as string | undefined) ?? null;

  if (!orgId || !role || !ALLOWED_ROLES.has(role.toLowerCase())) {
    return { supabase, orgId, role, ok: false as const };
  }
  return { supabase, orgId, role, ok: true as const };
}

function sanitisePhone(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed || null;
}

function sanitiseEmail(raw: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { ok: false, error: "Please enter a valid email address" };
  }
  return { ok: true, value: trimmed.toLowerCase() };
}

// ─── Create Branch ───────────────────────────────────────────────────────────

export async function createBranchAction(
  _prev: BranchActionResult | null,
  formData: FormData
): Promise<BranchActionResult> {
  const name = String(formData.get("name") ?? "").trim();
  const address = String(formData.get("address") ?? "").trim() || null;
  const phone = sanitisePhone(String(formData.get("phone") ?? ""));
  const emailResult = sanitiseEmail(String(formData.get("email") ?? ""));

  if (!name) {
    return { ok: false, error: "Branch name is required" };
  }
  if (name.length > 80) {
    return { ok: false, error: "Branch name is too long" };
  }
  if (!emailResult.ok) return emailResult;

  const ctx = await getAdminContext();
  if (!ctx.ok) {
    return {
      ok: false,
      error: "Only an admin or manager can create branches",
    };
  }
  const { supabase, orgId } = ctx;

  // Capability gate: branches.count is a lifetime quota (active branches),
  // so we count actual rows rather than incrementing a counter. That way
  // deactivating a branch immediately frees a slot.
  const { count: branchCount } = await supabase
    .from("branches")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("is_active", true);

  try {
    await checkLifetimeQuota("branches.count", branchCount ?? 0);
  } catch (e) {
    if (e instanceof QuotaExceededError) {
      const limit = e.limit ?? 1;
      return {
        ok: false,
        error: `Your plan allows up to ${limit} active branch${limit === 1 ? "" : "es"}. Upgrade to add more.`,
      };
    }
    throw e;
  }

  const { data, error } = await supabase
    .from("branches")
    .insert({
      org_id: orgId,
      name,
      address,
      phone,
      email: emailResult.value,
      is_active: true,
    })
    .select("id")
    .maybeSingle();

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/settings/branches");
  return { ok: true, id: data?.id, message: "Branch created" };
}

// ─── Update Branch ───────────────────────────────────────────────────────────

export async function updateBranchAction(
  _prev: BranchActionResult | null,
  formData: FormData
): Promise<BranchActionResult> {
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { ok: false, error: "Missing branch id" };

  const name = String(formData.get("name") ?? "").trim();
  const address = String(formData.get("address") ?? "").trim() || null;
  const phone = sanitisePhone(String(formData.get("phone") ?? ""));
  const emailResult = sanitiseEmail(String(formData.get("email") ?? ""));

  if (!name) return { ok: false, error: "Branch name is required" };
  if (!emailResult.ok) return emailResult;

  const ctx = await getAdminContext();
  if (!ctx.ok) {
    return { ok: false, error: "Only an admin or manager can edit branches" };
  }
  const { supabase, orgId } = ctx;

  const { error } = await supabase
    .from("branches")
    .update({ name, address, phone, email: emailResult.value })
    .eq("id", id)
    .eq("org_id", orgId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/settings/branches");
  return { ok: true, message: "Branch updated" };
}

// ─── Activate / Deactivate Branch ────────────────────────────────────────────

export async function setBranchActiveAction(
  branchId: string,
  isActive: boolean
): Promise<BranchActionResult> {
  if (!branchId) return { ok: false, error: "Missing branch id" };

  const ctx = await getAdminContext();
  if (!ctx.ok) {
    return {
      ok: false,
      error: "Only an admin or manager can change branch status",
    };
  }
  const { supabase, orgId } = ctx;

  // Safety: never deactivate the last active branch — the org would be
  // unusable and operational data (orders, shifts, inventory) depends on
  // having at least one active branch.
  if (!isActive) {
    const { count } = await supabase
      .from("branches")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("is_active", true);
    if ((count ?? 0) <= 1) {
      return {
        ok: false,
        error: "At least one active branch is required.",
      };
    }
  }

  const { error } = await supabase
    .from("branches")
    .update({ is_active: isActive })
    .eq("id", branchId)
    .eq("org_id", orgId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/settings/branches");
  return {
    ok: true,
    message: isActive ? "Branch activated" : "Branch deactivated",
  };
}
