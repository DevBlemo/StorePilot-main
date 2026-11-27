import Link from "next/link";
import { Users } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { notFound } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import { parseTableParams, buildSearchClause, pageCountFor } from "@/lib/admin/table-query";
import { AdminTableSearch, AdminPagination } from "@/components/admin/admin-table-controls";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { CustomerRowActions } from "@/components/admin/customer-row-actions";
import { NewCustomerButton } from "@/components/admin/new-customer-button";
import { adminPath } from "@/lib/admin/paths";

interface CustomerRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  business_name: string | null;
  tax_id: string | null;
  outstanding_balance: number;
  credit_limit: number;
  loyalty_points: number;
  loyalty_tier: string;
  notes: string | null;
  deleted_at: string | null;
  created_at: string;
}

export default async function OrgCustomersPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { id } = await params;
  const { supabase } = await requirePlatformAdmin();
  const table = parseTableParams(await searchParams);

  const { data: sub } = await supabase
    .from("subscriptions")
    .select("id, org_id, organisations:org_id (name, slug)")
    .eq("id", id)
    .maybeSingle();
  if (!sub) notFound();

  const subscription = sub as unknown as {
    id: string;
    org_id: string;
    organisations: { name: string; slug: string } | null;
  };
  const orgName = subscription.organisations?.name ?? "(unnamed org)";
  const orgSlug = subscription.organisations?.slug ?? "";

  const session = await loadActiveSupportSession();
  const sessionActive = session?.target_org_id === subscription.org_id;

  // Searched and paged in Postgres. `count: exact` is what lets the footer
  // say how many matched rather than how many happened to be fetched.
  let query = supabase
    .from("customers")
    .select(
      "id, name, email, phone, address, business_name, tax_id, outstanding_balance, credit_limit, loyalty_points, loyalty_tier, notes, deleted_at, created_at",
      { count: "exact" }
    )
    .eq("org_id", subscription.org_id);

  const clause = buildSearchClause(table.q, {
    text: ["name", "email", "phone", "business_name", "tax_id", "address", "loyalty_tier"],
    numeric: ["outstanding_balance", "loyalty_points"],
    uuid: ["id"],
  });
  if (clause) query = query.or(clause);

  const result = sessionActive
    ? await query.order("created_at", { ascending: false }).range(table.from, table.to)
    : { data: null, count: 0 };

  const customers = (result.data as CustomerRow[] | null) ?? [];
  const total = result.count ?? 0;

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={subscription.id}
        orgName={orgName}
        orgSlug={orgSlug}
        active="customers"
        sessionActive={sessionActive}
      />

      {!sessionActive ? (
        <SessionRequired subscriptionId={subscription.id} />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="w-full sm:max-w-md">
              <AdminTableSearch
                placeholder="Search name, email, phone, balance…"
                hint="Matches any of: name, email, phone, business, tax ID, address, tier, balance, points."
              />
            </div>
            <NewCustomerButton
              orgId={subscription.org_id}
              orgLabel={orgName}
              subscriptionId={subscription.id}
            />
          </div>
          <Card>
            <CardContent className="p-0">
              <div className="sp-table-scroll"><table className="w-full min-w-3xl text-sm">
                <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                  <tr>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Customer</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Contact</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Loyalty</th>
                    <th className="px-4 py-2 text-right font-medium">
                      Outstanding
                    </th>
                    <th className="px-4 py-2 text-right font-medium">
                      Credit limit
                    </th>
                    <th className="w-8 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {customers.map((c) => {
                    const archived = c.deleted_at !== null;
                    return (
                      <tr
                        key={c.id}
                        className={`hover:bg-accent/20 ${
                          archived ? "opacity-50" : ""
                        }`}
                      >
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{c.name}</span>
                            {archived && (
                              <Badge
                                variant="outline"
                                className="text-[10px] text-muted-foreground"
                              >
                                archived
                              </Badge>
                            )}
                          </div>
                          {c.business_name && (
                            <div className="text-[11px] text-muted-foreground">
                              {c.business_name}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2 text-xs">
                          {c.email && <div>{c.email}</div>}
                          {c.phone && (
                            <div className="text-muted-foreground">
                              {c.phone}
                            </div>
                          )}
                          {!c.email && !c.phone && (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          <Badge variant="outline" className="text-[10px]">
                            {c.loyalty_tier}
                          </Badge>
                          <span className="ml-1 text-[11px] text-muted-foreground">
                            {c.loyalty_points} pts
                          </span>
                        </td>
                        <td
                          className={`px-4 py-2 text-right tabular-nums ${
                            c.outstanding_balance > 0
                              ? "font-medium text-destructive"
                              : "text-muted-foreground"
                          }`}
                        >
                          {Number(c.outstanding_balance).toLocaleString(
                            undefined,
                            {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            }
                          )}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">
                          {Number(c.credit_limit).toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="px-2 py-2 text-right">
                          <CustomerRowActions
                            customer={{
                              id: c.id,
                              name: c.name,
                              email: c.email,
                              phone: c.phone,
                              address: c.address,
                              business_name: c.business_name,
                              tax_id: c.tax_id,
                              credit_limit: c.credit_limit,
                              loyalty_tier: c.loyalty_tier,
                              notes: c.notes,
                              deleted_at: c.deleted_at,
                            }}
                            orgId={subscription.org_id}
                            orgLabel={orgName}
                            subscriptionId={subscription.id}
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {customers.length === 0 && (
                    <tr>
                      <td colSpan={6}>
                        <EmptyState
                          icon={<Users />}
                          title="No customers"
                          /* An empty table means two different things and the
                            user needs to know which — a failed search sends
                            them looking for a bug otherwise. */
                          description={table.q
                          ? `No customers match “${table.q}”.`
                          : "This organisation has no customers yet."}
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table></div>
              <AdminPagination
                page={table.page}
                pageCount={pageCountFor(total, table.pageSize)}
                total={total}
                pageSize={table.pageSize}
                label="customers"
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function SessionRequired({ subscriptionId }: { subscriptionId: string }) {
  return (
    <Card className="border-warning/30 bg-warning-subtle">
      <CardContent className="space-y-3 p-6 text-sm">
        <p>
          Customer records contain PII: name, contact details, balances.
          Start a support session for this organisation to view them.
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
