import Link from "next/link";
import { Inbox } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { loadTenantViewerContext } from "@/lib/admin/tenant-viewer";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { SessionRequired } from "@/components/admin/session-required";
import { adminPath } from "@/lib/admin/paths";

export const metadata = { title: "Operations · Tenant" };

/**
 * Tenant supply-chain viewer: the inventory-adjacent modules that had no
 * admin surface at all — suppliers, purchase orders, stock takes, branch
 * transfers and production runs.
 *
 * Kept as one tab with ?view= sub-views rather than five tabs: they are all
 * "how stock moves", they are each low-traffic, and the tab strip is already
 * ten entries wide on a phone.
 *
 * Read-only. Every list is bounded — these are investigation aids, not
 * exports, and an unbounded read of a busy tenant's movements would be a
 * slow page for no benefit.
 */

const VIEWS = [
  "suppliers",
  "purchase-orders",
  "stock-takes",
  "transfers",
  "production",
] as const;
type View = (typeof VIEWS)[number];

const VIEW_LABEL: Record<View, string> = {
  suppliers: "Suppliers",
  "purchase-orders": "Purchase orders",
  "stock-takes": "Stock takes",
  transfers: "Transfers",
  production: "Production",
};

const ROW_LIMIT = 100;

function money(n: number | null | undefined): string {
  return `GH₵ ${Number(n ?? 0).toLocaleString("en-GH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function stamp(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("en-GH") : "—";
}

function person(p: { first_name: string; last_name: string } | null): string {
  if (!p) return "—";
  return `${p.first_name} ${p.last_name}`.trim() || "—";
}

type Named = { name: string } | null;
type Person = { first_name: string; last_name: string } | null;

const STATUS_TONE: Record<string, "success" | "warning" | "destructive" | "secondary"> = {
  draft: "secondary",
  ordered: "warning",
  partial: "warning",
  received: "success",
  cancelled: "destructive",
  submitted: "success",
  in_transit: "warning",
};

function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={STATUS_TONE[status] ?? "secondary"}>
      {status.replace(/_/g, " ")}
    </Badge>
  );
}

export default async function OrgOperationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await loadTenantViewerContext(id);

  const view: View = VIEWS.includes(sp.view as View)
    ? (sp.view as View)
    : "suppliers";

  type SupplierRow = {
    id: string; name: string; contact_name: string | null; email: string | null;
    phone: string | null; payment_terms: string | null; is_active: boolean;
    created_at: string; branch: Named;
  };
  type PoRow = {
    id: string; status: string; total_amount: number; expected_at: string | null;
    received_at: string | null; created_at: string;
    supplier: Named; branch: Named; creator: Person;
  };
  type StockTakeRow = {
    id: string; status: string; submitted_at: string | null; created_at: string;
    notes: string | null; branch: Named; creator: Person; submitter: Person;
  };
  type TransferRow = {
    id: string; status: string; shipped_at: string | null; received_at: string | null;
    created_at: string; source: Named; destination: Named; creator: Person;
  };
  type ProductionRow = {
    id: string; batches: number; output_quantity: number; notes: string | null;
    created_at: string; recipe: Named; branch: Named; producer: Person;
  };

  let suppliers: SupplierRow[] = [];
  let purchaseOrders: PoRow[] = [];
  let stockTakes: StockTakeRow[] = [];
  let transfers: TransferRow[] = [];
  let production: ProductionRow[] = [];
  let loadError: string | null = null;

  if (ctx.sessionActive) {
    if (view === "suppliers") {
      const { data, error } = await ctx.supabase
        .from("suppliers")
        .select(
          "id, name, contact_name, email, phone, payment_terms, is_active, created_at, branch:branch_id(name)"
        )
        .eq("org_id", ctx.orgId)
        .order("is_active", { ascending: false })
        .order("name")
        .limit(ROW_LIMIT);
      if (error) loadError = error.message;
      suppliers = (data as unknown as SupplierRow[] | null) ?? [];
    }

    if (view === "purchase-orders") {
      const { data, error } = await ctx.supabase
        .from("purchase_orders")
        .select(
          `id, status, total_amount, expected_at, received_at, created_at,
           supplier:supplier_id(name), branch:branch_id(name),
           creator:profiles!purchase_orders_created_by_fkey(first_name, last_name)`
        )
        .eq("org_id", ctx.orgId)
        .order("created_at", { ascending: false })
        .limit(ROW_LIMIT);
      if (error) loadError = error.message;
      purchaseOrders = (data as unknown as PoRow[] | null) ?? [];
    }

    if (view === "stock-takes") {
      const { data, error } = await ctx.supabase
        .from("stock_takes")
        .select(
          `id, status, submitted_at, created_at, notes,
           branch:branch_id(name),
           creator:profiles!stock_takes_created_by_fkey(first_name, last_name),
           submitter:profiles!stock_takes_submitted_by_fkey(first_name, last_name)`
        )
        .eq("org_id", ctx.orgId)
        .order("created_at", { ascending: false })
        .limit(ROW_LIMIT);
      if (error) loadError = error.message;
      stockTakes = (data as unknown as StockTakeRow[] | null) ?? [];
    }

    if (view === "transfers") {
      const { data, error } = await ctx.supabase
        .from("transfer_orders")
        .select(
          `id, status, shipped_at, received_at, created_at,
           source:source_branch_id(name), destination:destination_branch_id(name),
           creator:profiles!transfer_orders_created_by_fkey(first_name, last_name)`
        )
        .eq("org_id", ctx.orgId)
        .order("created_at", { ascending: false })
        .limit(ROW_LIMIT);
      if (error) loadError = error.message;
      transfers = (data as unknown as TransferRow[] | null) ?? [];
    }

    if (view === "production") {
      const { data, error } = await ctx.supabase
        .from("production_batches")
        .select(
          `id, batches, output_quantity, notes, created_at,
           recipe:recipe_id(name), branch:branch_id(name),
           producer:profiles!production_batches_produced_by_fkey(first_name, last_name)`
        )
        .eq("org_id", ctx.orgId)
        .order("created_at", { ascending: false })
        .limit(ROW_LIMIT);
      if (error) loadError = error.message;
      production = (data as unknown as ProductionRow[] | null) ?? [];
    }
  }

  const base = adminPath(`/subscriptions/${ctx.subscriptionId}/operations`);

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={ctx.subscriptionId}
        orgName={ctx.orgName}
        orgSlug={ctx.orgSlug}
        active="operations"
        sessionActive={ctx.sessionActive}
      />

      {!ctx.sessionActive ? (
        <SessionRequired
          subscriptionId={ctx.subscriptionId}
          subject="supply-chain records"
        />
      ) : (
        <>
          <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden">
            {VIEWS.map((v) => (
              <Link
                key={v}
                href={v === "suppliers" ? base : `${base}?view=${v}`}
                className={`relative -mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                  view === v
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {VIEW_LABEL[v]}
              </Link>
            ))}
          </nav>

          {loadError && (
            <Card className="border-destructive/30 bg-danger-subtle">
              <CardContent className="p-4 text-sm">
                Couldn&apos;t load these records: {loadError}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="p-0">
              <div className="sp-table-scroll">
                {view === "suppliers" && (
                  <table className="w-full min-w-3xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Supplier</th>
                        <th className="px-4 py-2">Contact</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2">Payment terms</th>
                        <th className="px-4 py-2">State</th>
                        <th className="px-4 py-2">Added</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {suppliers.map((s) => (
                        <tr key={s.id}>
                          <td className="px-4 py-2.5 font-medium text-foreground">
                            {s.name}
                          </td>
                          <td className="px-4 py-2.5">
                            <p>{s.contact_name ?? "—"}</p>
                            <p className="text-xs text-muted-foreground">
                              {[s.email, s.phone].filter(Boolean).join(" · ") || "—"}
                            </p>
                          </td>
                          <td className="px-4 py-2.5">{s.branch?.name ?? "All branches"}</td>
                          <td className="px-4 py-2.5">{s.payment_terms ?? "—"}</td>
                          <td className="px-4 py-2.5">
                            {s.is_active ? (
                              <Badge variant="success">Active</Badge>
                            ) : (
                              <Badge variant="outline">Inactive</Badge>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {stamp(s.created_at)}
                          </td>
                        </tr>
                      ))}
                      {suppliers.length === 0 && <EmptyRow colSpan={6} what="suppliers" />}
                    </tbody>
                  </table>
                )}

                {view === "purchase-orders" && (
                  <table className="w-full min-w-3xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Raised</th>
                        <th className="px-4 py-2">Supplier</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2">Raised by</th>
                        <th className="px-4 py-2">Expected</th>
                        <th className="px-4 py-2">Received</th>
                        <th className="px-4 py-2">Status</th>
                        <th className="px-4 py-2 text-right">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {purchaseOrders.map((p) => (
                        <tr key={p.id}>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {stamp(p.created_at)}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-foreground">
                            {p.supplier?.name ?? "—"}
                          </td>
                          <td className="px-4 py-2.5">{p.branch?.name ?? "—"}</td>
                          <td className="px-4 py-2.5">{person(p.creator)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {stamp(p.expected_at)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {stamp(p.received_at)}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={p.status} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums">
                            {money(p.total_amount)}
                          </td>
                        </tr>
                      ))}
                      {purchaseOrders.length === 0 && (
                        <EmptyRow colSpan={8} what="purchase orders" />
                      )}
                    </tbody>
                  </table>
                )}

                {view === "stock-takes" && (
                  <table className="w-full min-w-3xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Started</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2">Started by</th>
                        <th className="px-4 py-2">Submitted by</th>
                        <th className="px-4 py-2">Submitted</th>
                        <th className="px-4 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {stockTakes.map((s) => (
                        <tr key={s.id}>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {stamp(s.created_at)}
                          </td>
                          <td className="px-4 py-2.5">{s.branch?.name ?? "—"}</td>
                          <td className="px-4 py-2.5">{person(s.creator)}</td>
                          <td className="px-4 py-2.5">{person(s.submitter)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {stamp(s.submitted_at)}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={s.status} />
                          </td>
                        </tr>
                      ))}
                      {stockTakes.length === 0 && (
                        <EmptyRow colSpan={6} what="stock takes" />
                      )}
                    </tbody>
                  </table>
                )}

                {view === "transfers" && (
                  <table className="w-full min-w-3xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Raised</th>
                        <th className="px-4 py-2">From</th>
                        <th className="px-4 py-2">To</th>
                        <th className="px-4 py-2">Raised by</th>
                        <th className="px-4 py-2">Shipped</th>
                        <th className="px-4 py-2">Received</th>
                        <th className="px-4 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {transfers.map((t) => (
                        <tr key={t.id}>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {stamp(t.created_at)}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-foreground">
                            {t.source?.name ?? "—"}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-foreground">
                            {t.destination?.name ?? "—"}
                          </td>
                          <td className="px-4 py-2.5">{person(t.creator)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {stamp(t.shipped_at)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {stamp(t.received_at)}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={t.status} />
                          </td>
                        </tr>
                      ))}
                      {transfers.length === 0 && (
                        <EmptyRow colSpan={7} what="branch transfers" />
                      )}
                    </tbody>
                  </table>
                )}

                {view === "production" && (
                  <table className="w-full min-w-2xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Produced</th>
                        <th className="px-4 py-2">Recipe</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2">By</th>
                        <th className="px-4 py-2 text-right">Batches</th>
                        <th className="px-4 py-2 text-right">Output</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {production.map((p) => (
                        <tr key={p.id}>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {stamp(p.created_at)}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-foreground">
                            {p.recipe?.name ?? "—"}
                          </td>
                          <td className="px-4 py-2.5">{p.branch?.name ?? "—"}</td>
                          <td className="px-4 py-2.5">{person(p.producer)}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {p.batches}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {p.output_quantity}
                          </td>
                        </tr>
                      ))}
                      {production.length === 0 && (
                        <EmptyRow colSpan={6} what="production runs" />
                      )}
                    </tbody>
                  </table>
                )}
              </div>
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                Showing up to the {ROW_LIMIT} most recent records.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function EmptyRow({ colSpan, what }: { colSpan: number; what: string }) {
  return (
    <tr>
      <td colSpan={colSpan}>
        <EmptyState
          icon={<Inbox />}
          title={`No ${what}`}
          description={`This organisation has no ${what}.`}
        />
      </td>
    </tr>
  );
}
