"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSupabase } from "@/hooks/use-supabase";
import { useAuthStore } from "@/stores/auth-store";
import { normaliseEmail } from "@/lib/notifications/stock-alerts";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import type {
  StockNotification,
  StockNotificationRecipient,
} from "@/types/database";

export const stockNotificationKeys = {
  all: ["stock-notifications"] as const,
  recipients: () => [...stockNotificationKeys.all, "recipients"] as const,
  history: (limit: number) =>
    [...stockNotificationKeys.all, "history", limit] as const,
};

/**
 * The alert distribution list. RLS scopes it to the caller's org, so no
 * org filter is needed here — and adding one would only give a false sense
 * that the client is what enforces tenancy.
 */
export function useStockRecipients() {
  const supabase = useSupabase();

  return useQuery({
    queryKey: stockNotificationKeys.recipients(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_notification_recipients")
        .select("*")
        .order("created_at", { ascending: true });
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as StockNotificationRecipient[];
    },
  });
}

export type StockRecipientInput = {
  email: string;
  name?: string | null;
  role_label?: string | null;
  /** null = every branch. */
  branch_id?: string | null;
  notify_low_stock: boolean;
  notify_out_of_stock: boolean;
};

export function useAddStockRecipient() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.organisation?.id);

  return useMutation({
    mutationFn: async (input: StockRecipientInput) => {
      if (!orgId) throw new Error("No organisation");
      const { data, error } = await supabase
        .from("stock_notification_recipients")
        .insert({
          org_id: orgId,
          // Stored lowercased so the unique index — which keys on
          // lower(email) — and the dispatcher's dedupe agree with what the
          // list actually shows.
          email: normaliseEmail(input.email),
          name: input.name?.trim() || null,
          role_label: input.role_label?.trim() || null,
          branch_id: input.branch_id ?? null,
          notify_low_stock: input.notify_low_stock,
          notify_out_of_stock: input.notify_out_of_stock,
        })
        .select()
        .single();
      if (error) {
        throw new Error(
          friendlyErrorMessage(
            error,
            "That address is already on the list for this scope."
          )
        );
      }
      return data as StockNotificationRecipient;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: stockNotificationKeys.recipients(),
      }),
  });
}

export function useUpdateStockRecipient() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      ...updates
    }: Partial<StockRecipientInput> & { id: string; is_active?: boolean }) => {
      const payload: Record<string, unknown> = { ...updates };
      if (typeof updates.email === "string") {
        payload.email = normaliseEmail(updates.email);
      }
      const { data, error } = await supabase
        .from("stock_notification_recipients")
        .update(payload)
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(friendlyErrorMessage(error));
      return data as StockNotificationRecipient;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: stockNotificationKeys.recipients(),
      }),
  });
}

/**
 * Hard delete. Unlike suppliers or expenses there is no history to protect:
 * `stock_notifications.recipients` is a text snapshot of where each email
 * actually went, so removing a row from the list can't rewrite the past.
 */
export function useDeleteStockRecipient() {
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("stock_notification_recipients")
        .delete()
        .eq("id", id);
      if (error) throw new Error(friendlyErrorMessage(error));
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: stockNotificationKeys.recipients(),
      }),
  });
}

/** Delivery log — what was sent, to whom, and whether it landed. */
export function useStockNotificationHistory(limit = 20) {
  const supabase = useSupabase();

  return useQuery({
    queryKey: stockNotificationKeys.history(limit),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_notifications")
        .select("*, branches:branch_id(name)")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw new Error(friendlyErrorMessage(error));
      return (data ?? []) as Array<
        StockNotification & { branches?: { name: string } | null }
      >;
    },
  });
}
