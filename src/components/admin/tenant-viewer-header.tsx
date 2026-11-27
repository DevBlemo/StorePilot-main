import Link from "next/link";
import { ChevronLeft, Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { adminPath } from "@/lib/admin/paths";

interface Props {
  subscriptionId: string;
  orgName: string;
  orgSlug: string;
  /** Currently-viewed tab. Used to highlight the active link. */
  active:
    | "overview"
    | "orders"
    | "products"
    | "customers"
    | "staff"
    | "branches"
    | "inventory"
    | "operations"
    | "shifts"
    | "expenses"
    | "finance"
    | "activity";
  /** True when the caller has an active support session for this org. */
  sessionActive: boolean;
}

/**
 * Shared header for tenant-data viewer pages (orders / products /
 * customers / future invoices). Provides:
 *
 *   - Back link to the subscription detail page
 *   - Org identity row (name + slug)
 *   - Support-session indicator
 *   - Tab nav linking to sibling viewers
 *
 * Each viewer page renders its own table below this header. The
 * support session BANNER lives at the admin layout level — this
 * header just badges the state for the current viewer.
 */
export function TenantViewerHeader({
  subscriptionId,
  orgName,
  orgSlug,
  active,
  sessionActive,
}: Props) {
  // Ordered the way an admin reads a tenant: what they sold, what they sell,
  // who they sold it to, who works there, where — then the money, and finally
  // the trail of what everyone (including us) did.
  const tabs = [
    { key: "overview" as const, label: "Overview" },
    { key: "orders" as const, label: "Orders" },
    { key: "products" as const, label: "Products" },
    { key: "inventory" as const, label: "Inventory" },
    { key: "operations" as const, label: "Operations" },
    { key: "customers" as const, label: "Customers" },
    { key: "staff" as const, label: "Staff" },
    { key: "shifts" as const, label: "Shifts" },
    { key: "branches" as const, label: "Branches" },
    { key: "expenses" as const, label: "Expenses" },
    { key: "finance" as const, label: "Finance" },
    { key: "activity" as const, label: "Activity" },
  ];

  return (
    <div className="space-y-4">
      <div>
        <Link
          href={adminPath(`/subscriptions/${subscriptionId}`)}
          className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
          Back to subscription overview
        </Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-semibold tracking-tight">{orgName}</h1>
            <p className="break-all font-mono text-xs text-muted-foreground">{orgSlug}</p>
          </div>
          {sessionActive ? (
            <Badge variant="secondary" className="gap-1">
              <Eye className="h-3 w-3" />
              Support session active
            </Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              No active session
            </Badge>
          )}
        </div>
      </div>

      {/* Five tabs don't fit a phone. Scroll the strip sideways rather than
          letting flex squeeze the labels into two lines — shrink-0 plus
          nowrap keeps each tab at its natural width. */}
      <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => {
          const isActive = active === t.key;
          return (
            <Link
              key={t.key}
              href={adminPath(`/subscriptions/${subscriptionId}/${t.key}`)}
              className={`relative -mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
