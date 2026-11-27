import Link from "next/link";
import { Users } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { notFound } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { StaffRowActions } from "@/components/admin/staff-row-actions";
import type { StaffBranchOption } from "@/components/admin/staff-edit-dialog";
import { adminPath } from "@/lib/admin/paths";

interface StaffRow {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  role: string;
  branch_id: string | null;
  is_active: boolean;
  created_at: string;
  branches: { name: string } | null;
}

const PAGE_SIZE = 200;

export default async function OrgStaffPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase } = await requirePlatformAdmin();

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

  const [staffRes, branchesRes] = sessionActive
    ? await Promise.all([
        supabase
          .from("profiles")
          .select(
            "id, first_name, last_name, email, phone, role, branch_id, is_active, created_at, branches:branch_id (name)"
          )
          .eq("org_id", subscription.org_id)
          .order("is_active", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(PAGE_SIZE),
        supabase
          .from("branches")
          .select("id, name")
          .eq("org_id", subscription.org_id)
          .order("name", { ascending: true }),
      ])
    : [{ data: null }, { data: null }];

  const staff: StaffRow[] = (staffRes.data as StaffRow[] | null) ?? [];
  const branches: StaffBranchOption[] =
    (branchesRes.data as StaffBranchOption[] | null) ?? [];

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={subscription.id}
        orgName={orgName}
        orgSlug={orgSlug}
        active="staff"
        sessionActive={sessionActive}
      />

      {!sessionActive ? (
        <SessionRequired subscriptionId={subscription.id} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto"><table className="w-full min-w-2xl text-sm">
              <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Staff</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Role</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Branch</th>
                  <th className="whitespace-nowrap px-4 py-2 font-medium">Status</th>
                  <th className="w-8 px-2 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {staff.map((s) => {
                  const fullName = `${s.first_name} ${s.last_name}`.trim();
                  const suspended = !s.is_active;
                  const isOwner = s.role.toLowerCase() === "owner";

                  return (
                    <tr
                      key={s.id}
                      className={`hover:bg-accent/20 ${
                        suspended ? "opacity-50" : ""
                      }`}
                    >
                      <td className="px-4 py-2">
                        <div className="font-medium">{fullName}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {s.email}
                          {s.phone && ` · ${s.phone}`}
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <Badge
                          variant={isOwner ? "default" : "outline"}
                          className="text-[10px]"
                        >
                          {s.role}
                        </Badge>
                      </td>
                      <td className="px-4 py-2 text-xs">
                        {s.branches?.name ?? (
                          <span className="text-muted-foreground">None</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {suspended ? (
                          <Badge
                            variant="outline"
                            className="text-[10px] text-muted-foreground"
                          >
                            suspended
                          </Badge>
                        ) : (
                          <Badge
                            variant="secondary"
                            className="text-[10px]"
                          >
                            active
                          </Badge>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <StaffRowActions
                          staff={{
                            id: s.id,
                            first_name: s.first_name,
                            last_name: s.last_name,
                            email: s.email,
                            phone: s.phone,
                            role: s.role,
                            branch_id: s.branch_id,
                            is_active: s.is_active,
                          }}
                          orgId={subscription.org_id}
                          orgLabel={orgName}
                          subscriptionId={subscription.id}
                          branches={branches}
                        />
                      </td>
                    </tr>
                  );
                })}
                {staff.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState
                        icon={<Users />}
                        title="No staff yet"
                        description="This organisation has no staff yet."
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table></div>
            {staff.length >= PAGE_SIZE && (
              <div className="border-t border-border px-4 py-2 text-center text-xs text-muted-foreground">
                Showing the first {PAGE_SIZE} profiles.
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function SessionRequired({ subscriptionId }: { subscriptionId: string }) {
  return (
    <Card className="border-warning/30 bg-warning-subtle">
      <CardContent className="space-y-3 p-6 text-sm">
        <p>
          Staff records are user PII. Start a support session for this
          organisation to view or modify them.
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
