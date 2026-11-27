"use client";

import { Loader2 } from "lucide-react";
import type { UserDeletionPreview } from "@/lib/admin/actions";

/**
 * Shared dry-run preview UI for the user-side and org-side hard-delete
 * dialogs. Renders the four states (idle / loading / error / loaded)
 * with consistent styling, and special-cases the platform-admin and
 * orphan variants of UserDeletionPreview.
 */

export type PreviewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: UserDeletionPreview }
  | { status: "error"; error: string };

/** Headline tables shown in the preview. Operationally-important first.
 *  Tables not listed here still cascade — see the footer line. */
const HEADLINE_TABLES: Array<{ key: string; label: string }> = [
  { key: "profiles", label: "Staff profiles" },
  { key: "branches", label: "Branches" },
  { key: "products", label: "Products" },
  { key: "customers", label: "Customers" },
  { key: "orders", label: "POS orders" },
  { key: "payments", label: "Payments" },
  { key: "invoices", label: "Invoices" },
  { key: "shifts", label: "Shifts" },
  { key: "cash_movements", label: "Cash movements" },
  { key: "stock_adjustments", label: "Stock adjustments" },
  { key: "inventory", label: "Inventory rows" },
  { key: "suppliers", label: "Suppliers" },
  { key: "purchase_orders", label: "Purchase orders" },
  { key: "audit_logs", label: "Audit logs" },
  { key: "loyalty_ledger", label: "Loyalty entries" },
  { key: "time_clock_entries", label: "Time clock entries" },
];

export function DeletionPreviewBlock({ preview }: { preview: PreviewState }) {
  if (preview.status === "idle") return null;

  if (preview.status === "loading") {
    return (
      <div className="my-3 flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span>Counting what gets deleted…</span>
      </div>
    );
  }

  if (preview.status === "error") {
    return (
      <div className="my-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        Could not load the preview: {preview.error}. Deletion will still
        work; you just won&apos;t see exact counts up front.
      </div>
    );
  }

  const data = preview.data;

  if (data.kind === "platform_admin") {
    return (
      <div className="my-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
        This user is a platform admin. The delete action will refuse.
      </div>
    );
  }

  if (data.kind === "orphan") {
    return (
      <div className="my-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
        <strong>Orphan auth user.</strong> Deletion removes 1 auth.users row
        and nothing else (no profile, no organisation).
      </div>
    );
  }

  // tenant
  const nonZero = HEADLINE_TABLES.filter((t) => (data.counts[t.key] ?? 0) > 0);
  const totalRows = Object.values(data.counts).reduce((a, b) => a + b, 0);

  return (
    <div className="my-3 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-3 text-xs">
      <p className="mb-2 font-semibold text-foreground">
        What gets deleted ({data.orgName}):
      </p>

      <ul className="grid grid-cols-1 gap-x-4 gap-y-0.5 sm:grid-cols-2">
        <li>
          <span className="text-muted-foreground">Organisation:</span>{" "}
          <span className="font-medium">1</span>
        </li>
        <li>
          <span className="text-muted-foreground">Auth users:</span>{" "}
          <span className="font-medium">{data.authUsersToDelete}</span>
          {data.adminsPreserved > 0 && (
            <span className="ml-1 text-muted-foreground">
              ({data.adminsPreserved} admin
              {data.adminsPreserved === 1 ? "" : "s"} preserved)
            </span>
          )}
        </li>
        {nonZero.map((t) => (
          <li key={t.key}>
            <span className="text-muted-foreground">{t.label}:</span>{" "}
            <span className="font-medium">{data.counts[t.key]}</span>
          </li>
        ))}
      </ul>

      <p className="mt-2 text-[11px] text-muted-foreground">
        Plus line items, batch records, and other derivative rows that
        cascade with their parents. Total: <strong>~{totalRows}</strong>{" "}
        tenant rows across {HEADLINE_TABLES.length}+ tables.
      </p>
    </div>
  );
}
