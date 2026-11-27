"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { TimeClockEntry } from "@/types/database";

export const timeClockKeys = {
  all: ["time_clock"] as const,
  byEmployee: (id: string) => [...timeClockKeys.all, "employee", id] as const,
  recent: () => [...timeClockKeys.all, "recent"] as const,
  open: (id: string) => [...timeClockKeys.all, "open", id] as const,
};

export type TimeClockEntryWithEmployee = TimeClockEntry & {
  profiles: { first_name: string; last_name: string } | null;
  branches: { name: string } | null;
};

/** A single employee's clock entries (last 30). */
export function useTimeClockEntries(employeeId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!employeeId,
    queryKey: timeClockKeys.byEmployee(employeeId ?? ""),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("time_clock_entries")
        .select("*, branches(name)")
        .eq("employee_id", employeeId!)
        .order("clocked_in_at", { ascending: false })
        .limit(30);
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as TimeClockEntryWithEmployee[];
    },
  });
}

/** Recent clock entries across the org (admin view). */
export function useRecentTimeClock() {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);
  return useQuery({
    enabled: !!orgId,
    queryKey: timeClockKeys.recent(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("time_clock_entries")
        .select("*, profiles:employee_id(first_name, last_name), branches(name)")
        .order("clocked_in_at", { ascending: false })
        .limit(50);
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as TimeClockEntryWithEmployee[];
    },
  });
}

/** The current user's open time-clock entry (if any). */
export function useOpenTimeClock(employeeId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!employeeId,
    queryKey: timeClockKeys.open(employeeId ?? ""),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("time_clock_entries")
        .select("*")
        .eq("employee_id", employeeId!)
        .is("clocked_out_at", null)
        .maybeSingle();
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data as TimeClockEntry | null) ?? null;
    },
    staleTime: 30_000,
  });
}
