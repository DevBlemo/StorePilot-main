"use client";

import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type { LoyaltyLedgerEntry } from "@/types/database";

export const loyaltyKeys = {
  all: ["loyalty"] as const,
  ledger: (customerId: string) =>
    [...loyaltyKeys.all, "ledger", customerId] as const,
};

export type LoyaltyLedgerRow = LoyaltyLedgerEntry & {
  profiles: { first_name: string; last_name: string } | null;
};

export function useLoyaltyLedger(customerId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    enabled: !!customerId,
    queryKey: loyaltyKeys.ledger(customerId ?? ""),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("loyalty_ledger")
        .select("*, profiles:created_by(first_name, last_name)")
        .eq("customer_id", customerId!)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as LoyaltyLedgerRow[];
    },
  });
}
