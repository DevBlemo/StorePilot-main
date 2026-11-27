"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type VerifyCashierPinResult =
  | {
      ok: true;
      user_id: string;
      first_name: string;
      last_name: string;
      role: string;
      branch_id: string | null;
    }
  | { ok: false; error: string };

/**
 * Verify a 4-digit cashier PIN against the caller's org (or specific branch
 * if provided), then promote that cashier to be the device's active user via
 * set_active_cashier RPC.
 *
 * Server-side guards in /lib/auth/guard.ts read pos_device_sessions on every
 * request and apply the active cashier's permissions instead of the
 * device-owner's. Without that DB write, a cashier punching in could simply
 * type /overview into the URL and the manager's dashboard would load.
 *
 * PINs are now enforced to be unique per branch, allowing the same PIN across
 * different branches within an organisation. If a branch_id is provided, the
 * lookup is scoped to that branch only. Otherwise, searches org-wide
 * (backward compatible).
 *
 * The plaintext PIN never leaves this stack frame and is never logged.
 * Generic "Invalid PIN" on miss — never enumerate.
 */
export async function verifyCashierPinAction(
  pin: string,
  branchId?: string
): Promise<VerifyCashierPinResult> {
  if (!/^\d{4}$/.test(pin)) {
    return { ok: false, error: "PIN must be 4 digits" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("verify_employee_pin", {
    p_plain_pin: pin,
    p_branch_id: branchId ?? null,
  });

  if (error) {
    return { ok: false, error: friendlyErrorMessage(error) };
  }

  const result = data as {
    match: boolean;
    user_id?: string;
    first_name?: string;
    last_name?: string;
    role?: string;
    branch_id?: string | null;
  };

  if (!result?.match || !result.user_id) {
    return { ok: false, error: "Invalid PIN" };
  }

  // Persist the active cashier on the device's session row. If this fails
  // the cashier shouldn't be allowed at the till — server-side guards
  // wouldn't recognise them and the device would fall back to the owner's
  // permissions, which is the leak we're closing.
  const { error: setErr } = await supabase.rpc("set_active_cashier", {
    p_cashier_id: result.user_id,
  });
  if (setErr) {
    return { ok: false, error: friendlyErrorMessage(setErr) };
  }

  return {
    ok: true,
    user_id: result.user_id,
    first_name: result.first_name ?? "",
    last_name: result.last_name ?? "",
    role: result.role ?? "cashier",
    branch_id: result.branch_id ?? null,
  };
}

/**
 * Clear the active cashier on the device. Used by the "Switch cashier"
 * dropdown — wipes pos_device_sessions so dashboard guards revert to the
 * device-owner's permissions.
 */
export async function clearActiveCashierAction(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("clear_active_cashier");
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true };
}

/** Same window as MAX_SESSION_MS in lib/pos/terminal-persistence.ts. */
const MAX_CASHIER_SESSION_MS = 12 * 60 * 60 * 1000;

export type RestoreCashierResult =
  | {
      ok: true;
      /** The signed-in device account — scopes the till's stored state. */
      device_user_id: string;
      cashier: {
        user_id: string;
        first_name: string;
        last_name: string;
        role: string;
        branch_id: string | null;
      } | null;
    }
  | { ok: false; error: string };

/**
 * Resume the cashier punched in on this device after a reload, from the
 * server's record (pos_device_sessions) rather than the browser's copy.
 *
 * Returns the cashier only if the server still has `expectedCashierId`
 * punched in, the PIN was entered within the session limit, and the cashier
 * is still an active member of the same organisation. Anything else — a
 * different cashier punched in elsewhere on this account, an expired or
 * deactivated cashier — returns null and the till asks for a PIN. An expired
 * record is cleared so the back-office guards stop applying it too.
 */
export async function restoreActiveCashierAction(
  expectedCashierId: string
): Promise<RestoreCashierResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const { data: row } = await supabase
    .from("pos_device_sessions")
    .select("active_cashier_id, updated_at")
    .eq("user_id", user.id)
    .maybeSingle();

  const none = { ok: true as const, device_user_id: user.id, cashier: null };
  if (!row?.active_cashier_id || row.active_cashier_id !== expectedCashierId) {
    return none;
  }
  if (Date.now() - new Date(row.updated_at as string).getTime() > MAX_CASHIER_SESSION_MS) {
    await supabase.rpc("clear_active_cashier");
    return none;
  }

  const [{ data: me }, { data: cashier }] = await Promise.all([
    supabase.from("profiles").select("org_id").eq("id", user.id).maybeSingle(),
    supabase
      .from("profiles")
      .select("id, first_name, last_name, role, branch_id, org_id, is_active")
      .eq("id", row.active_cashier_id)
      .maybeSingle(),
  ]);
  if (!cashier || !me || cashier.org_id !== me.org_id || cashier.is_active === false) {
    await supabase.rpc("clear_active_cashier");
    return none;
  }

  return {
    ok: true,
    device_user_id: user.id,
    cashier: {
      user_id: cashier.id as string,
      first_name: (cashier.first_name as string) ?? "",
      last_name: (cashier.last_name as string) ?? "",
      role: (cashier.role as string) ?? "cashier",
      branch_id: (cashier.branch_id as string | null) ?? null,
    },
  };
}

/**
 * Did the sale with this offline_id reach the server? Used after a reload
 * that interrupted a checkout, so the till never charges the same cart twice.
 */
export async function findOrderByOfflineIdAction(
  offlineId: string
): Promise<{ ok: true; order_id: string | null } | { ok: false; error: string }> {
  if (!offlineId) return { ok: true, order_id: null };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("orders")
    .select("id")
    .eq("offline_id", offlineId)
    .maybeSingle();
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true, order_id: (data?.id as string | undefined) ?? null };
}
