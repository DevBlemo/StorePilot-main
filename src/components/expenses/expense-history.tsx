"use client";

import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { useSupabase } from "@/hooks/use-supabase";
import { useExpenseCategories } from "@/hooks/use-expenses";
import { formatMoney, PAYMENT_METHOD_LABEL } from "@/lib/expenses/shared";

/**
 * Every change to one expense, oldest first: who, when, and each field's
 * value before and after. Read from the activity trail (audit_logs), which
 * the database writes for every change and nobody can edit (00093), with
 * the person at the keyboard as the author (00101).
 *
 * The activity trail is readable by owners and managers only, so for
 * anyone else this shows nothing.
 */

type Entry = {
  id: string;
  action: string;
  created_at: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  profiles: { first_name: string | null; last_name: string | null } | null;
};

const FIELDS: { key: string; label: string }[] = [
  { key: "amount", label: "Amount" },
  { key: "description", label: "Description" },
  { key: "category_id", label: "Category" },
  { key: "expense_date", label: "Date" },
  { key: "payment_method", label: "Paid with" },
  { key: "vendor_name", label: "Paid to" },
  { key: "branch_id", label: "Branch" },
  { key: "notes", label: "Notes" },
  { key: "receipt_path", label: "Receipt" },
  { key: "status", label: "Status" },
  { key: "rejection_reason", label: "Rejection reason" },
  { key: "cancel_reason", label: "Cancel reason" },
];

const STATUS: Record<string, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

function headline(e: Entry): string {
  if (e.action === "create") return "Recorded";
  if (e.action === "delete") return "Deleted";
  const before = e.old_values?.status;
  const after = e.new_values?.status;
  if (before !== after) {
    if (after === "approved") return "Approved";
    if (after === "rejected") return "Rejected";
    if (after === "cancelled") return "Cancelled";
    if (after === "pending") return "Edited and sent for approval again";
  }
  return "Edited";
}

export function ExpenseHistory({ expenseId }: { expenseId: string }) {
  const supabase = useSupabase();
  const { data: categories } = useExpenseCategories(true);

  const { data } = useQuery({
    queryKey: ["expense-history", expenseId],
    queryFn: async (): Promise<Entry[]> => {
      const { data, error } = await supabase
        .from("audit_logs")
        .select("id, action, created_at, old_values, new_values, profiles:user_id ( first_name, last_name )")
        .eq("entity_type", "expenses")
        .eq("entity_id", expenseId)
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) return [];
      return (data ?? []) as unknown as Entry[];
    },
  });

  if (!data || data.length === 0) return null;

  const show = (key: string, v: unknown): string => {
    if (v === null || v === undefined || v === "") return "none";
    if (key === "amount") return formatMoney(Number(v));
    if (key === "category_id") return categories?.find((c) => c.id === v)?.name ?? "another category";
    if (key === "payment_method") return PAYMENT_METHOD_LABEL[String(v) as keyof typeof PAYMENT_METHOD_LABEL] ?? String(v);
    if (key === "status") return STATUS[String(v)] ?? String(v);
    if (key === "branch_id") return "a branch";
    if (key === "receipt_path") return "attached";
    return String(v);
  };

  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <History className="h-3.5 w-3.5" /> History
      </p>
      <ol className="space-y-2 border-l pl-3">
        {data.map((e) => {
          const who = e.profiles
            ? `${e.profiles.first_name ?? ""} ${e.profiles.last_name ?? ""}`.trim() || "Someone"
            : "System";
          const changes =
            e.action === "update"
              ? FIELDS.filter(
                  (f) =>
                    f.key !== "status" &&
                    JSON.stringify(e.old_values?.[f.key] ?? null) !== JSON.stringify(e.new_values?.[f.key] ?? null)
                )
              : [];
          return (
            <li key={e.id} className="text-sm">
              <p>
                <span className="font-medium">{headline(e)}</span> by {who}
              </p>
              <p className="text-xs text-muted-foreground">
                {new Date(e.created_at).toLocaleString("en-GH", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </p>
              {changes.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-xs">
                  {changes.map((f) => (
                    <li key={f.key} className="break-words">
                      <span className="text-muted-foreground">{f.label}:</span>{" "}
                      <span className="line-through opacity-70">{show(f.key, e.old_values?.[f.key])}</span> →{" "}
                      <span className="font-medium">{show(f.key, e.new_values?.[f.key])}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
