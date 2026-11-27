import Link from "next/link";
import { ShoppingCart } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { notFound } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { OrderRowActions } from "@/components/admin/order-row-actions";
import { adminPath } from "@/lib/admin/paths";

interface OrderItemRow {
  product_name: string;
  quantity: number;
  /** Pack sold; null for base-unit lines. */
  unit_name: string | null;
  unit_price: number;
  total_amount: number;
}

interface OrderRow {
  id: string;
  branch_id: string;
  status: string;
  source: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  currency: string;
  created_at: string;
  branches: { name: string } | null;
  cashier_id: string;
  order_items: OrderItemRow[];
}

/**
 * Summarise a basket for the list row.
 *
 * A timestamp and a total tell an admin nothing about *what* the customer
 * bought, which is the first question on any support call. Embedded with the
 * order rather than fetched per row: fifty separate item queries to render
 * one page is the classic N+1, and PostgREST will nest them in the same
 * request for free.
 */
function describeItems(items: OrderItemRow[]): string {
  if (!items?.length) return "No line items";
  const parts = items.map(
    (i) =>
      `${Number(i.quantity)}${i.unit_name ? ` ${i.unit_name}` : ""} × ${i.product_name}`
  );
  // Two names plus a count reads at a glance; the full list lives on the
  // order's own page.
  if (parts.length <= 2) return parts.join(", ");
  return `${parts.slice(0, 2).join(", ")} +${parts.length - 2} more`;
}

const PAGE_SIZE = 50;

export default async function OrgOrdersPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase } = await requirePlatformAdmin();

  // Resolve subscription → org for the header chrome.
  const { data: sub } = await supabase
    .from("subscriptions")
    .select("id, org_id, organisations:org_id (name, slug)")
    .eq("id", id)
    .maybeSingle();
  if (!sub) notFound();

  // supabase-js types joined relations as arrays even when the FK is
  // many-to-one. Cast through unknown to assert the runtime shape.
  const subscription = sub as unknown as {
    id: string;
    org_id: string;
    organisations: { name: string; slug: string } | null;
  };
  const orgName = subscription.organisations?.name ?? "(unnamed org)";
  const orgSlug = subscription.organisations?.slug ?? "";

  // Support-session gate: tenant data is only readable with an active
  // session for this org. If missing, render the placeholder + a link
  // back to the detail page where the admin can start one.
  const session = await loadActiveSupportSession();
  const sessionActive = session?.target_org_id === subscription.org_id;

  const orders: OrderRow[] = sessionActive
    ? (
        (
          await supabase
            .from("orders")
            .select(
              "id, branch_id, status, source, subtotal, discount_amount, tax_amount, total_amount, currency, created_at, cashier_id, branches:branch_id (name), order_items (product_name, quantity, unit_name, unit_price, total_amount)"
            )
            .eq("org_id", subscription.org_id)
            .order("created_at", { ascending: false })
            .limit(PAGE_SIZE)
        ).data as OrderRow[] | null
      ) ?? []
    : [];

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={subscription.id}
        orgName={orgName}
        orgSlug={orgSlug}
        active="orders"
        sessionActive={sessionActive}
      />

      {!sessionActive ? (
        <SessionRequired subscriptionId={subscription.id} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto"><table className="w-full min-w-3xl text-sm">
              <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">When</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Items</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Branch</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Status</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Source</th>
                  <th className="px-4 py-2 text-right font-medium">Total</th>
                  <th className="w-8 px-2 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {orders.map((o) => (
                  <tr key={o.id} className="hover:bg-accent/20">
                    <td className="px-4 py-2 text-xs text-muted-foreground">
                      <Link
                        href={adminPath(`/subscriptions/${subscription.id}/orders/${o.id}`)}
                        className="hover:underline"
                      >
                        {new Date(o.created_at).toLocaleString()}
                        <div className="mt-0.5 font-mono text-[10px]">
                          {o.id.slice(0, 8)}…
                        </div>
                      </Link>
                    </td>
                    <td className="max-w-xs px-4 py-2">
                      <Link
                        href={adminPath(`/subscriptions/${subscription.id}/orders/${o.id}`)}
                        className="block truncate text-xs font-medium hover:underline"
                        title={o.order_items
                          ?.map(
                            (i) =>
                              `${Number(i.quantity)}${i.unit_name ? ` ${i.unit_name}` : ""} × ${i.product_name}`
                          )
                          .join(", ")}
                      >
                        {describeItems(o.order_items)}
                      </Link>
                      <span className="text-[11px] text-muted-foreground">
                        {o.order_items?.length ?? 0} line
                        {(o.order_items?.length ?? 0) === 1 ? "" : "s"}
                        {Number(o.discount_amount) > 0 &&
                          ` · ${Number(o.discount_amount).toFixed(2)} off`}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-xs">
                      {o.branches?.name ?? (
                        <span className="text-muted-foreground">None</span>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <OrderStatusBadge status={o.status} />
                    </td>
                    <td className="px-4 py-2 text-xs">
                      <Badge variant="outline" className="text-[10px]">
                        {o.source}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums">
                      {o.currency}{" "}
                      {Number(o.total_amount).toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <OrderRowActions
                        order={{
                          id: o.id,
                          status: o.status,
                          total_amount: o.total_amount,
                          currency: o.currency,
                        }}
                        orgId={subscription.org_id}
                        subscriptionId={subscription.id}
                      />
                    </td>
                  </tr>
                ))}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState
                        icon={<ShoppingCart />}
                        title="No orders yet"
                        description="This organisation has no orders yet."
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table></div>
            {orders.length >= PAGE_SIZE && (
              <div className="border-t border-border px-4 py-2 text-center text-xs text-muted-foreground">
                Showing the {PAGE_SIZE} most-recent orders. Pagination
                arrives when there are more than a couple hundred.
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function OrderStatusBadge({ status }: { status: string }) {
  const tone =
    status === "completed"
      ? "secondary"
      : status === "refunded" || status === "voided"
        ? "destructive"
        : "outline";
  return <Badge variant={tone as "secondary" | "destructive" | "outline"}>{status}</Badge>;
}

function SessionRequired({ subscriptionId }: { subscriptionId: string }) {
  return (
    <Card className="border-warning/30 bg-warning-subtle">
      <CardContent className="space-y-3 p-6 text-sm">
        <p>
          Tenant orders are PII. Start a support session for this organisation
          to view them.
        </p>
        <Link
          href={adminPath(`/subscriptions/${subscriptionId}?support=required`)}
          className="inline-flex text-sm font-medium text-primary underline-offset-2 hover:underline"
        >
          Open support session →
        </Link>
      </CardContent>
    </Card>
  );
}
