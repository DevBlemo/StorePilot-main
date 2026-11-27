"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { checkLifetimeQuota } from "@/lib/capabilities/enforce";
import { QuotaExceededError } from "@/lib/capabilities/types";
import { sendEmail } from "@/lib/email/send";
import { EmployeeInviteEmail } from "@/lib/email/templates/employee-invite";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { UserRole } from "@/types/database";
import { loadGuardedSession } from "@/lib/auth/guard";
import { EXPENSE_PERMISSION_GRANTERS, PRICE_PERMISSION_GRANTERS } from "@/lib/auth/permissions";

const ORG_ADMIN_ROLES = new Set(["owner", "admin", "manager", "super_admin"]);

export type InviteEmployeeInput = {
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  pin?: string;
  /**
   * Branches this employee can work at. The first id is the primary branch
   * (mirrored to profiles.branch_id). Empty/omitted falls back server-side
   * to the caller's home branch.
   */
  branch_ids?: string[];
};

export type InviteResult =
  | { ok: true; tempPassword: string; email: string }
  | { ok: false; error: string };

export type EmployeeActionResult =
  | { ok: true; message?: string }
  | { ok: false; error: string };

/**
 * Invite a new employee via the invite_employee RPC.
 * Returns the temporary password so the admin can share it.
 */
export async function inviteEmployee(
  input: InviteEmployeeInput
): Promise<InviteResult> {
  const supabase = await createClient();

  // Capability gate: staff.active is a lifetime quota of active profiles.
  // Counting before the RPC means we reject *before* an auth.users row is
  // created — important because the invite RPC creates an auth user and a
  // profiles row in one transaction; failing post-invite would orphan
  // the auth user.
  const {
    data: { user: caller },
  } = await supabase.auth.getUser();
  if (!caller) return { ok: false, error: "You must be signed in" };

  const { data: callerProfile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", caller.id)
    .maybeSingle();
  const callerOrgId = callerProfile?.org_id as string | undefined;
  if (!callerOrgId) return { ok: false, error: "Profile not found" };

  const { count: activeStaff } = await supabase
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("org_id", callerOrgId)
    .eq("is_active", true);

  try {
    await checkLifetimeQuota("staff.active", activeStaff ?? 0);
  } catch (e) {
    if (e instanceof QuotaExceededError) {
      const limit = e.limit ?? 0;
      return {
        ok: false,
        error: `Your plan allows up to ${limit} active staff. Deactivate a user or upgrade to add more.`,
      };
    }
    throw e;
  }

  // Server-side mirror of the form's cashier-needs-PIN rule. The dialog
  // also enforces this, but a tampered client can't bypass it here.
  if (input.role === "cashier" && !input.pin) {
    return {
      ok: false,
      error:
        "Cashiers need a 4-digit POS PIN. They use it to punch in at the till. Set one and retry.",
    };
  }
  if (input.pin && !/^\d{4}$/.test(input.pin)) {
    return { ok: false, error: "POS PIN must be exactly 4 digits." };
  }

  const nameParts = input.name.trim().split(/\s+/);
  const firstName = nameParts[0] ?? input.name;
  const lastName = nameParts.slice(1).join(" ") || "";

  // Generate a readable temporary password
  const tempPassword = crypto.randomUUID().slice(0, 8) + "Ax1!";

  const { error } = await supabase.rpc("invite_employee", {
    p_email: input.email,
    p_password: tempPassword,
    p_first_name: firstName,
    p_last_name: lastName,
    p_phone: input.phone ?? null,
    p_role: input.role,
    p_pin: input.pin ?? null,
    // Migration 00020 swapped the single p_branch_id for an array. Empty
    // arrays fall back server-side to the caller's home branch, but the
    // dialog requires at least one selection so that path is rare.
    p_branch_ids:
      input.branch_ids && input.branch_ids.length > 0
        ? input.branch_ids
        : null,
  });

  if (error) {
    return { ok: false, error: friendlyErrorMessage(error) };
  }

  // Fire-and-log the invite email. Failures here MUST NOT block the
  // invite — the temp password is still returned to the admin so they
  // can share it manually if the email never lands.
  try {
    const [{ data: inviterProfile }, { data: org }] = await Promise.all([
      supabase
        .from("profiles")
        .select("first_name, last_name")
        .eq("id", caller.id)
        .maybeSingle(),
      supabase
        .from("organisations")
        .select("name")
        .eq("id", callerOrgId)
        .maybeSingle(),
    ]);

    const inviterName = [inviterProfile?.first_name, inviterProfile?.last_name]
      .filter(Boolean)
      .join(" ") || "Your administrator";
    const businessName = org?.name ?? "your team";

    const h = await headers();
    const host = h.get("host") ?? "localhost:3000";
    const proto =
      h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    const loginUrl = `${proto}://${host}/login`;

    await sendEmail({
      to: input.email,
      subject: `You're invited to ${businessName} on StorePilot`,
      template: EmployeeInviteEmail({
        employeeFirstName: firstName,
        businessName,
        inviterName,
        role: input.role,
        email: input.email.toLowerCase(),
        tempPassword,
        loginUrl,
      }),
      tags: [
        { name: "category", value: "transactional" },
        { name: "type", value: "employee_invite" },
      ],
    });
  } catch (e) {
    console.error("[inviteEmployee] welcome email failed:", e);
  }

  return { ok: true, tempPassword, email: input.email.toLowerCase() };
}

/**
 * Change an employee's role. Enforced rules (also guarded by the
 * enforce_owner_rules DB trigger — this is the friendly error surface):
 *   1. Caller must be an org admin (Owner / Admin / Manager / Super Admin).
 *   2. Cannot assign 'Owner' to anyone (reserved for founder + future transfer flow).
 *   3. Cannot demote the last Owner of the org.
 */
export async function updateEmployeeRoleAction(
  targetUserId: string,
  newRole: string
): Promise<EmployeeActionResult> {
  if (!targetUserId) return { ok: false, error: "Missing user id" };
  if (!newRole) return { ok: false, error: "Missing role" };

  const supabase = await createClient();
  const {
    data: { user: caller },
  } = await supabase.auth.getUser();
  if (!caller) return { ok: false, error: "You must be signed in" };

  const { data: callerProfile } = await supabase
    .from("profiles")
    .select("org_id, role")
    .eq("id", caller.id)
    .maybeSingle();

  const callerRole = (callerProfile?.role as string | undefined) ?? null;
  const callerOrg = (callerProfile?.org_id as string | undefined) ?? null;

  if (!callerOrg || !callerRole || !ORG_ADMIN_ROLES.has(callerRole.toLowerCase())) {
    return { ok: false, error: "You don't have permission to change roles" };
  }

  // Reject "Owner" assignment through this action. The DB trigger also
  // blocks it, but we fail fast with a clearer message.
  if (newRole.toLowerCase() === "owner") {
    return {
      ok: false,
      error: "The Owner role cannot be assigned. Use a transfer-ownership flow.",
    };
  }

  // Load target to decide whether we'd be demoting the last Owner.
  const { data: target } = await supabase
    .from("profiles")
    .select("id, org_id, role")
    .eq("id", targetUserId)
    .maybeSingle();

  if (!target) return { ok: false, error: "Employee not found" };
  if (target.org_id !== callerOrg) {
    return { ok: false, error: "Employee is in a different organisation" };
  }

  if ((target.role as string)?.toLowerCase() === "owner") {
    const { count } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("org_id", callerOrg)
      .ilike("role", "owner");

    if ((count ?? 0) <= 1) {
      return {
        ok: false,
        error:
          "Cannot change role. This is the only Owner of the business. Transfer ownership first.",
      };
    }
  }

  const { error } = await supabase
    .from("profiles")
    .update({ role: newRole })
    .eq("id", targetUserId);

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/employees");
  return { ok: true, message: "Role updated" };
}

/**
 * Grant or revoke one employee's permission to change prices in the POS
 * cart. Owner/admin only, judged on the effective identity so a cashier
 * punched in on an owner's tablet can't grant it to themselves. Migration
 * 00088 enforces the same rule in the database.
 */
export async function setEmployeePricePermissionAction(
  targetUserId: string,
  enabled: boolean
): Promise<EmployeeActionResult> {
  if (!targetUserId) return { ok: false, error: "Missing user id" };

  const ctx = await loadGuardedSession();
  if (!ctx.user) return { ok: false, error: "You must be signed in" };
  if (!PRICE_PERMISSION_GRANTERS.has((ctx.effectiveRole ?? "").toLowerCase())) {
    return {
      ok: false,
      error: "Only an owner or admin can change who may adjust prices",
    };
  }

  const supabase = await createClient();
  const { data: target } = await supabase
    .from("profiles")
    .select("id, org_id")
    .eq("id", targetUserId)
    .maybeSingle();
  if (!target) return { ok: false, error: "Employee not found" };
  if (target.org_id !== ctx.user.org_id) {
    return { ok: false, error: "Employee is in a different organisation" };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ can_apply_discounts: enabled })
    .eq("id", targetUserId);
  if (error) {
    // The column arrives with migration 00088. Without it PostgREST answers
    // PGRST204 ("could not find the column"), which the generic mapper turns
    // into "something went wrong" — name the real cause instead.
    if (error.code === "PGRST204" || error.code === "42703" || /can_apply_discounts/.test(error.message)) {
      return {
        ok: false,
        error:
          "Price permissions aren't set up in the database yet. Run migration 00088_employee_price_permission.sql, then try again.",
      };
    }
    return { ok: false, error: friendlyErrorMessage(error) };
  }

  revalidatePath("/employees");
  return { ok: true };
}

/**
 * The owner's per-employee Expenses switch (profiles.can_manage_expenses,
 * migration 00101). Owners and admins only, judged on the effective user;
 * the database trigger enforces the same rule. The change itself lands in
 * the activity trail through the profiles audit trigger (who, when, before
 * and after).
 */
export async function setEmployeeExpensePermissionAction(
  targetUserId: string,
  enabled: boolean
): Promise<EmployeeActionResult> {
  if (!targetUserId) return { ok: false, error: "Missing user id" };

  const ctx = await loadGuardedSession();
  if (!ctx.user) return { ok: false, error: "You must be signed in" };
  if (!EXPENSE_PERMISSION_GRANTERS.has((ctx.effectiveRole ?? "").toLowerCase())) {
    return { ok: false, error: "Only an owner or admin can change who may use Expenses" };
  }

  const supabase = await createClient();
  const { data: target } = await supabase
    .from("profiles")
    .select("id, org_id")
    .eq("id", targetUserId)
    .maybeSingle();
  if (!target) return { ok: false, error: "Employee not found" };
  if (target.org_id !== ctx.user.org_id) {
    return { ok: false, error: "Employee is in a different organisation" };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ can_manage_expenses: enabled })
    .eq("id", targetUserId);
  if (error) {
    if (error.code === "PGRST204" || error.code === "42703" || /can_manage_expenses/.test(error.message)) {
      return {
        ok: false,
        error:
          "Expenses access isn't set up in the database yet. Run migration 00101_expense_access_grant.sql, then try again.",
      };
    }
    return { ok: false, error: friendlyErrorMessage(error) };
  }

  revalidatePath("/employees");
  revalidatePath("/organisation");
  return { ok: true };
}

/**
 * Set or change an employee's POS PIN. The plaintext is sent over HTTPS to
 * the server action and never echoed back. The RPC bcrypt-hashes it before
 * storing in profiles.pin_hash.
 *
 * PINs are now enforced to be unique per branch within an org. If two
 * employees at the same branch try to use the same PIN, this will fail.
 */
export async function setEmployeePinAction(
  targetUserId: string,
  pin: string
): Promise<EmployeeActionResult> {
  if (!targetUserId) return { ok: false, error: "Missing user id" };
  if (!/^\d{4}$/.test(pin)) {
    return { ok: false, error: "PIN must be exactly 4 digits" };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_employee_pin", {
    p_target_user_id: targetUserId,
    p_plain_pin: pin,
  });

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/employees");
  return { ok: true, message: "PIN updated" };
}

/**
 * Check if a PIN is available (not in use by another employee at the same
 * branch). Used for real-time validation in the PIN assignment UI.
 */
export async function checkPinAvailabilityAction(
  pin: string,
  branchId: string
): Promise<{ available: boolean; reason?: string }> {
  if (!branchId) {
    return { available: false, reason: "Branch is required" };
  }
  if (!/^\d{4}$/.test(pin)) {
    return { available: false, reason: "PIN must be exactly 4 digits" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("check_pin_availability", {
    p_plain_pin: pin,
    p_branch_id: branchId,
  });

  if (error) {
    return { available: false, reason: friendlyErrorMessage(error) };
  }

  return {
    available: data?.available ?? false,
    reason: data?.reason,
  };
}

/**
 * Remove an employee's POS PIN. They can no longer use PIN switching at
 * the till until a new PIN is set.
 */
export async function clearEmployeePinAction(
  targetUserId: string
): Promise<EmployeeActionResult> {
  if (!targetUserId) return { ok: false, error: "Missing user id" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("clear_employee_pin", {
    p_target_user_id: targetUserId,
  });

  if (error) return { ok: false, error: friendlyErrorMessage(error) };

  revalidatePath("/employees");
  return { ok: true, message: "PIN cleared" };
}

/**
 * Send a password reset email to an employee so they can set their own password.
 */
export async function sendPasswordResetEmail(email: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/login`,
  });

  if (error) {
    return { ok: false, error: friendlyErrorMessage(error) };
  }

  return { ok: true };
}
