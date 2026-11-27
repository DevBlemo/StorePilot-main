import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { loadTenantViewerContext } from "@/lib/admin/tenant-viewer";
import { SessionRequired } from "@/components/admin/session-required";
import { adminPath } from "@/lib/admin/paths";

/**
 * One order in full, from the admin side.
 *
 * The list can only afford a summary; this is where a support conversation
 * actually gets answered — what was bought, at what price, how it was paid
 * for, by whom, and whether any of it came back. Everything is read in a
 * single request with the relations embedded rather than a query per panel.
 */

type Item = {
  id: string;
  product_name: string;
  /** In the unit SOLD — boxes when the line was sold by the box. */
  quantity: number;
  /** Pack sold, stamped at time of sale. null = the product's base unit. */
  unit_name: string | null;
  unit_factor: number | null;
  /** quantity * unit_factor — the stock the line actually consumed. */
  base_quantity: number | null;
  unit_price: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  notes: string | null;
  metadata: Record<string, unknown> | null;
};

type Payment = {
  id: string;
  method: string;
  amount: number;
  status: string;
  provider_ref: string | null;
  provider_data: Record<string, unknown> | null;
  created_at: string;
};

type Order = {
  id: string;
  status: string;
  source: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  currency: string;
  notes: string | null;
  created_at: string;
  branches: { name: string } | null;
  customers: { name: string; email: string | null; phone: string | null } | null;
  order_items: Item[];
  payments: Payment[];
};

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string; orderId: string }>;
}) {
  const { id, orderId } = await params;
  const ctx = await loadTenantViewerContext(id);

  const { data } = ctx.sessionActive
    ? await ctx.supabase
        .from("orders")
        .select(
          `id, status, source, subtotal, discount_amount, tax_amount, total_amount,
           currency, notes, created_at,
           branches:branch_id (name),
           customers:customer_id (name, email, phone),
           order_items (id, product_name, quantity, unit_name, unit_factor, base_quantity, unit_price, discount_amount, tax_amount, total_amount, notes, metadata),
           payments (id, method, amount, status, provider_ref, provider_data, created_at)`
        )
        .eq("id", orderId)
        .eq("org_id", ctx.orgId)
        .maybeSingle()
    : { data: null };

  if (ctx.sessionActive && !data) notFound();
  const order = data as unknown as Order | null;

  const money = (n: number) =>
    `${order?.currency ?? ""} ${Number(n ?? 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`.trim();

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={adminPath(`/subscriptions/${ctx.subscriptionId}/orders`)}
          className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
          Back to orders
        </Link>
        <h1 className="mt-2 break-words text-2xl font-semibold tracking-tight">
          {ctx.orgName}
        </h1>
        <p className="break-all font-mono text-xs text-muted-foreground">{orderId}</p>
      </div>

      {!ctx.sessionActive || !order ? (
        <SessionRequired subscriptionId={ctx.subscriptionId} subject="order details" />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Badge
              variant="outline"
              className={
                order.status === "completed"
                  ? "border-transparent bg-success-subtle text-success"
                  : order.status === "refunded" || order.status === "voided"
                    ? "border-transparent bg-danger-subtle text-destructive"
                    : "text-muted-foreground"
              }
            >
              {order.status}
            </Badge>
            <Badge variant="outline">{order.source}</Badge>
            <span className="text-sm text-muted-foreground">
              {new Date(order.created_at).toLocaleString()}
            </span>
            {order.branches?.name && (
              <span className="text-sm text-muted-foreground">
                · {order.branches.name}
              </span>
            )}
          </div>

          {order.customers && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Customer</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <p className="font-medium">{order.customers.name}</p>
                <p className="break-words text-xs text-muted-foreground">
                  {[order.customers.email, order.customers.phone]
                    .filter(Boolean)
                    .join(" · ") || "No contact details"}
                </p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                Items ({order.order_items?.length ?? 0})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="sp-table-scroll">
                <table className="w-full min-w-2xl text-sm">
                  <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">Product</th>
                      <th className="px-4 py-2 text-right font-medium">Qty</th>
                      <th className="px-4 py-2 text-right font-medium">Stock used</th>
                      <th className="px-4 py-2 text-right font-medium">Unit price</th>
                      <th className="px-4 py-2 text-right font-medium">Discount</th>
                      <th className="px-4 py-2 text-right font-medium">Tax</th>
                      <th className="px-4 py-2 text-right font-medium">Line total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(order.order_items ?? []).map((i) => (
                      <tr key={i.id}>
                        <td className="px-4 py-2">
                          <span className="font-medium">{i.product_name}</span>
                          {i.notes && (
                            <div className="text-xs text-muted-foreground">{i.notes}</div>
                          )}
                          {/* Figures a sheet carried that the sale itself has
                              no column for — profit, expense — land here via
                              the sales importer. Shown so an imported order
                              can be reconciled against its source. */}
                          {i.metadata && Object.keys(i.metadata).length > 0 && (
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              {Object.entries(i.metadata)
                                .filter(([k]) => k !== "imported")
                                .map(([k, v]) => `${k}: ${String(v)}`)
                                .join(" · ")}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">
                          {Number(i.quantity)}
                          {i.unit_name ? ` ${i.unit_name}` : ""}
                        </td>
                        {/* What the sale took off the shelf. For a line sold
                            by the box these differ, and the difference is
                            exactly what a stock-discrepancy ticket is about. */}
                        <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">
                          {Number(
                            i.base_quantity ??
                            Number(i.quantity) * Number(i.unit_factor ?? 1)
                          ).toLocaleString()}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">
                          {money(i.unit_price)}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">
                          {Number(i.discount_amount) > 0 ? money(i.discount_amount) : "—"}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">
                          {Number(i.tax_amount) > 0 ? money(i.tax_amount) : "—"}
                        </td>
                        <td className="px-4 py-2 text-right font-medium tabular-nums">
                          {money(i.total_amount)}
                        </td>
                      </tr>
                    ))}
                    {(order.order_items?.length ?? 0) === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                          This order has no line items.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Totals</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-sm">
                <Row label="Subtotal" value={money(order.subtotal)} />
                <Row label="Discount" value={money(order.discount_amount)} />
                <Row label="Tax" value={money(order.tax_amount)} />
                <div className="border-t pt-1.5">
                  <Row label="Total" value={money(order.total_amount)} strong />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Payments ({order.payments?.length ?? 0})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {(order.payments ?? []).length === 0 && (
                  <p className="text-muted-foreground">No payment recorded.</p>
                )}
                {(order.payments ?? []).map((p) => (
                  <div key={p.id} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium capitalize">
                        {p.method.replace(/_/g, " ")}
                      </p>
                      <p className="break-words text-xs text-muted-foreground">
                        {new Date(p.created_at).toLocaleString()}
                        {p.provider_ref && ` · ${p.provider_ref}`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tabular-nums">{money(p.amount)}</p>
                      <Badge
                        variant="outline"
                        className={
                          p.status === "completed"
                            ? "border-transparent text-[10px] bg-success-subtle text-success"
                            : "text-[10px] text-muted-foreground"
                        }
                      >
                        {p.status}
                      </Badge>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {order.notes && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Notes</CardTitle>
              </CardHeader>
              <CardContent className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                {order.notes}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={strong ? "font-medium" : "text-muted-foreground"}>
        {label}
      </span>
      <span className={`tabular-nums ${strong ? "text-base font-semibold" : ""}`}>
        {value}
      </span>
    </div>
  );
}
