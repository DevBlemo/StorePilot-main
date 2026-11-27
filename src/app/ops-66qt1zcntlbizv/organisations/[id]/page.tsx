import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { getOwnerContact } from "@/lib/admin/owner-emails";
import { ChangePlanForm } from "@/components/admin/change-plan-form";
import type { Organisation, Plan } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

/**
 * Organisation gateway.
 *
 * The full tenant detail surface lives at /admin/subscriptions/[id] and is
 * addressed by *subscription* id — so an org that has never been given a
 * plan had no address at all, and no row on the Organisations list to click.
 * The Subscriptions tab couldn't help either: it queries `subscriptions`, so
 * an org without one never appears there. The two paths into a tenant both
 * assumed a subscription already existed.
 *
 * This page is that missing address. If the org has a subscription it just
 * forwards to the real detail page. If it doesn't, it offers the one action
 * that unblocks everything else — assign a plan — and then forwards, because
 * `admin_set_subscription_plan` creates the subscription on the way through.
 */
export default async function AdminOrganisationGatewayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase } = await requirePlatformAdmin();

  const { data: org } = await supabase
    .from("organisations")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!org) notFound();
  const organisation = org as Organisation;

  const { data: sub } = await supabase
    .from("subscriptions")
    .select("id")
    .eq("org_id", id)
    .maybeSingle();

  // Already provisioned — the real page owns everything from here.
  if (sub?.id) redirect(adminPath(`/subscriptions/${sub.id}`));

  const [{ data: plans }, owner] = await Promise.all([
    supabase.from("plans").select("*").eq("is_active", true).order("sort_order"),
    getOwnerContact(id),
  ]);

  const planList = (plans as Plan[] | null) ?? [];

  return (
    <div className="space-y-6">
      <Link
        href={adminPath("/organisations")}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" />
        Organisations
      </Link>

      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {organisation.name}
          </h1>
          {organisation.deleted_at ? (
            <Badge variant="destructive">soft-deleted</Badge>
          ) : organisation.is_active ? (
            <Badge variant="secondary">live</Badge>
          ) : (
            <Badge variant="outline">inactive</Badge>
          )}
          <Badge variant="outline" className="text-[11px]">
            {organisation.industry}
          </Badge>
        </div>
        <p className="mt-1 font-mono text-xs text-muted-foreground">
          {organisation.slug}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">No subscription yet</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            This organisation has never been given a plan, so it has no
            subscription record — which is why it couldn&apos;t be opened from
            the list. Assign a plan to create one; you&apos;ll land on the full
            detail page, where staff, orders, products, customers, branch
            overrides, and support sessions all live.
          </p>

          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="type-label text-muted-foreground">
                Owner
              </dt>
              <dd>{owner?.email ?? "—"}</dd>
            </div>
            <div>
              <dt className="type-label text-muted-foreground">
                Created
              </dt>
              <dd>{new Date(organisation.created_at).toLocaleDateString()}</dd>
            </div>
          </dl>

          {planList.length > 0 ? (
            <div className="border-t pt-4">
              <ChangePlanForm
                orgId={organisation.id}
                currentPlanId={null}
                plans={planList}
              />
            </div>
          ) : (
            <p className="border-t pt-4 text-sm text-destructive">
              No active plans exist yet. Create one under Plans first.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
