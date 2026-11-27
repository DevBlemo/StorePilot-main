"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { Profile, Order } from "@/types/database";

export const employeeDetailKeys = {
  detail: (id: string) => ["employee", "detail", id] as const,
  orders: (id: string) => ["employee", "orders", id] as const,
  stats: (id: string) => ["employee", "stats", id] as const,
};

export type EmployeeProfile = Profile & {
  branches: { name: string } | null;
};

export type EmployeeStats = {
  totalOrders: number;
  totalRevenue: number;
  avgOrderValue: number;
  totalItemsSold: number;
  lastOrderDate: string | null;
};

/** Fetch a single employee profile */
export function useEmployeeProfile(id: string) {
  const supabase = useSupabase();

  return useQuery({
    queryKey: employeeDetailKeys.detail(id),
    queryFn: async () => {
      // Disambiguate the embed (see use-staff.ts) — profile_branches added
      // in 00017 makes a plain `branches(name)` ambiguous.
      const { data, error } = await supabase
        .from("profiles")
        .select("*, branches!branch_id(name)")
        .eq("id", id)
        .single();
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as EmployeeProfile;
    },
    enabled: !!id,
  });
}

/** Fetch performance stats for an employee */
export function useEmployeeStats(id: string) {
  const supabase = useSupabase();

  return useQuery({
    queryKey: employeeDetailKeys.stats(id),
    queryFn: async () => {
      const { data: orders, error } = await supabase
        .from("orders")
        .select("id, total_amount, created_at, status")
        .eq("cashier_id", id)
        .eq("status", "completed");

      if (error) throw new Error(friendlyErrorMessage(error));

      type OrderRow = { id: string; total_amount: number; created_at: string; status: string };
      const completed = (orders ?? []) as OrderRow[];
      const totalRevenue = completed.reduce((s, o) => s + o.total_amount, 0);
      const totalOrders = completed.length;
      const lastOrder = completed.length > 0
        ? completed.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0]
        : null;

      // Get items sold count. The `id` column above was missing originally,
      // which made this query a no-op (an `.in` with an empty array returns
      // nothing) — the count would always read zero. Fixed alongside the
      // type tightening below.
      const orderIds = completed.map((o) => o.id).filter(Boolean);
      const { data: items } = orderIds.length > 0
        ? await supabase
          .from("order_items")
          .select("quantity, base_quantity")
          .in("order_id", orderIds)
        : { data: [] as { quantity: number | null; base_quantity: number | null }[] };

      type ItemRow = { quantity: number | null; base_quantity: number | null };
      // Base units, matching the sales reports: a cashier who sold two boxes
      // of four moved eight items, and counting it as two would understate
      // them against a colleague selling the same goods loose.
      const totalItemsSold = ((items ?? []) as ItemRow[]).reduce(
        (s, i) => s + Number(i.base_quantity ?? i.quantity ?? 0),
        0
      );

      return {
        totalOrders,
        totalRevenue,
        avgOrderValue: totalOrders > 0 ? totalRevenue / totalOrders : 0,
        totalItemsSold,
        lastOrderDate: lastOrder?.created_at ?? null,
      } as EmployeeStats;
    },
    enabled: !!id,
  });
}

/** Fetch recent orders handled by this employee */
export function useEmployeeOrders(id: string) {
  const supabase = useSupabase();

  return useQuery({
    queryKey: employeeDetailKeys.orders(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("*, customers(name)")
        .eq("cashier_id", id)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as (Order & { customers: { name: string } | null })[];
    },
    enabled: !!id,
  });
}
