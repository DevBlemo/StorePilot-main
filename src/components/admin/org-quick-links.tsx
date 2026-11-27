import Link from "next/link";
import {
  Receipt,
  Package,
  Users as UsersIcon,
  Eye,
  EyeOff,
  Boxes,
  Wallet,
  ScrollText,
  BarChart3,
  UserCog,
  Building2,
  CreditCard,
  Truck,
  Clock,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { adminPath } from "@/lib/admin/paths";

interface Props {
  subscriptionId: string;
  sessionActive: boolean;
}

/**
 * Quick-links card surfaced on the subscription detail page. Each link
 * goes to a session-gated tenant-data viewer (orders / products /
 * customers). When no session is active for this org, the links still
 * resolve — the viewer page itself shows a "start a session" placeholder.
 */
export function OrgQuickLinks({ subscriptionId, sessionActive }: Props) {
  // Mirrors the tab strip in tenant-viewer-header.tsx — every viewer is
  // reachable from here, in the same order, so the two never drift.
  const items = [
    {
      href: adminPath(`/subscriptions/${subscriptionId}/overview`),
      label: "Overview",
      icon: BarChart3,
      description: "Headline figures for sales, stock, money and people.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/orders`),
      label: "Orders",
      icon: Receipt,
      description: "Sales history, per branch, with totals + status.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/products`),
      label: "Products",
      icon: Package,
      description: "Catalogue with prices and costs.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/customers`),
      label: "Customers",
      icon: UsersIcon,
      description: "Customer records, loyalty, outstanding balances.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/inventory`),
      label: "Inventory",
      icon: Boxes,
      description: "Stock on hand per branch, and the movements behind it.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/operations`),
      label: "Operations",
      icon: Truck,
      description: "Suppliers, purchase orders, stock takes, transfers, production.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/staff`),
      label: "Staff",
      icon: UserCog,
      description: "Who works there, their roles and branch assignment.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/shifts`),
      label: "Shifts",
      icon: Clock,
      description: "Till sessions, cash variance, drawer movements, time clock.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/branches`),
      label: "Branches",
      icon: Building2,
      description: "Locations, their plans, and what each one holds.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/expenses`),
      label: "Expenses",
      icon: CreditCard,
      description: "Spending, categories, budgets, recurring and receipts.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/finance`),
      label: "Finance",
      icon: Wallet,
      description: "Payments by method, and what invoices still owe.",
    },
    {
      href: adminPath(`/subscriptions/${subscriptionId}/activity`),
      label: "Activity",
      icon: ScrollText,
      description: "What their staff did — and what admin did to them.",
    },
  ];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">View tenant data</CardTitle>
          {sessionActive ? (
            <Badge variant="secondary" className="gap-1">
              <Eye className="h-3 w-3" />
              Session active
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1 text-muted-foreground">
              <EyeOff className="h-3 w-3" />
              Session required
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          PII-bearing tenant data. Requires an active support session for
          this organisation. Click into a viewer to start one if needed.
        </p>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="group flex items-start gap-3 rounded-lg border border-border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-accent/30"
            >
              <div className="rounded-md bg-muted p-2 text-muted-foreground group-hover:text-foreground">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-medium">{item.label}</div>
                <div className="text-xs text-muted-foreground">
                  {item.description}
                </div>
              </div>
            </Link>
          );
        })}
      </CardContent>
    </Card>
  );
}
