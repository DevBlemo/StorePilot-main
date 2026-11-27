"use server";

import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type TimeClockResult =
  | { ok: true; entry_id: string }
  | { ok: false; error: string };

export async function clockInAction(input: {
  employee_id: string;
  branch_id?: string | null;
  notes?: string;
}): Promise<TimeClockResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clock_in", {
    p_employee_id: input.employee_id,
    p_branch_id: input.branch_id ?? null,
    p_notes: input.notes ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { entry_id: string };
  return { ok: true, entry_id: result.entry_id };
}

export async function clockOutAction(input: {
  employee_id: string;
  notes?: string;
}): Promise<TimeClockResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clock_out", {
    p_employee_id: input.employee_id,
    p_notes: input.notes ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  const result = data as { entry_id: string };
  return { ok: true, entry_id: result.entry_id };
}

export async function correctTimeClockEntryAction(input: {
  entry_id: string;
  clocked_in_at: string;
  clocked_out_at: string | null;
  notes?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("correct_time_clock_entry", {
    p_entry_id: input.entry_id,
    p_clocked_in_at: input.clocked_in_at,
    p_clocked_out_at: input.clocked_out_at,
    p_notes: input.notes ?? null,
  });
  if (error) return { ok: false, error: friendlyErrorMessage(error) };
  return { ok: true };
}
