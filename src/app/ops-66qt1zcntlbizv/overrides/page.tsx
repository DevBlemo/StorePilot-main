import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import type { CapabilityOverride } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

interface OverrideJoin extends CapabilityOverride {
  organisations: { name: string; slug: string } | null;
  branches: { name: string } | null;
}

/**
 * Cross-org overrides browser. The per-subscription detail page handles
 * granting + revoking; this page is the bird's-eye view for finding
 * outliers ("which orgs have an inventory.stocktake override?") and
 * answering audit questions.
 */
export default async function AdminOverridesPage({
  searchParams,
}: {
  searchParams: Promise<{ key?: string; status?: string }>;
}) {
  const { supabase } = await requirePlatformAdmin();
  const params = await searchParams;
  const keyFilter = params.key?.trim() || null;
  const statusFilter = params.status?.trim() || "active";

  let query = supabase
    .from("capability_overrides")
    .select(
      "*, organisations:org_id(name, slug), branches:branch_id(name)"
    )
    .order("granted_at", { ascending: false });

  if (keyFilter) query = query.eq("capability_key", keyFilter);
  if (statusFilter === "active") query = query.is("revoked_at", null);
  if (statusFilter === "revoked") query = query.not("revoked_at", "is", null);

  const { data } = await query;
  const rows = (data as OverrideJoin[] | null) ?? [];

  // Build the unique-keys list for filter chips from the data we have.
  const distinctKeys = Array.from(
    new Set(rows.map((r) => r.capability_key))
  ).sort();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overrides</h1>
        <p className="text-sm text-muted-foreground">
          Capability grants that override plan defaults. Manage on a specific
          subscription page; this is the read-only roll-up across the platform.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-foreground">Status:</span>
        {[
          { v: "active", l: "Active" },
          { v: "revoked", l: "Revoked" },
          { v: "all", l: "All" },
        ].map((s) => {
          const isOn = statusFilter === s.v;
          const url = new URLSearchParams();
          if (s.v !== "active") url.set("status", s.v);
          if (keyFilter) url.set("key", keyFilter);
          const qs = url.toString();
          return (
            <Link
              key={s.v}
              href={adminPath(`/overrides${qs ? "?" + qs : ""}`)}
              className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                isOn
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:bg-accent"
              }`}
            >
              {s.l}
            </Link>
          );
        })}
        {distinctKeys.length > 0 && (
          <>
            <span className="ml-3 text-muted-foreground">Key:</span>
            <div className="flex flex-wrap gap-1">
              <Link
                href={adminPath(`/overrides${statusFilter !== "active" ? `?status=${statusFilter}` : ""}`)}
                className={`rounded-md border px-2.5 py-1 font-medium ${
                  !keyFilter
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-accent"
                }`}
              >
                all
              </Link>
              {distinctKeys.map((k) => {
                const url = new URLSearchParams();
                url.set("key", k);
                if (statusFilter !== "active") url.set("status", statusFilter);
                return (
                  <Link
                    key={k}
                    href={adminPath(`/overrides?${url.toString()}`)}
                    className={`rounded-md border px-2.5 py-1 font-mono text-[11px] ${
                      keyFilter === k
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    {k}
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{rows.length} override(s)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto"><table className="w-full min-w-3xl text-sm">
            <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
              <tr>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Org</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Capability</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Scope</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Value</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Reason</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Granted</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((o) => {
                const isActive =
                  o.revoked_at === null &&
                  (o.expires_at === null ||
                    new Date(o.expires_at) > new Date());
                return (
                  <tr key={o.id} className="hover:bg-accent/20">
                    <td className="px-4 py-2">
                      <div className="font-medium">
                        {o.organisations?.name ?? "(unnamed)"}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {o.organisations?.slug ?? o.org_id.slice(0, 8) + "…"}
                      </div>
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">
                      {o.capability_key}
                    </td>
                    <td className="px-4 py-2">
                      {o.scope === "org" ? (
                        <Badge variant="outline">org</Badge>
                      ) : (
                        <div>
                          <Badge variant="secondary">branch</Badge>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            {o.branches?.name ?? "(branch)"}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">
                      {JSON.stringify(o.value)}
                    </td>
                    <td className="px-4 py-2 text-xs">{o.reason}</td>
                    <td className="px-4 py-2 text-xs text-muted-foreground">
                      {new Date(o.granted_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2">
                      {o.revoked_at ? (
                        <Badge variant="outline" className="text-muted-foreground">
                          revoked
                        </Badge>
                      ) : isActive ? (
                        <Badge variant="secondary">active</Badge>
                      ) : (
                        <Badge variant="outline">expired</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={<SlidersHorizontal />}
                      title="No overrides found"
                      description="No overrides match the current filters."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table></div>
        </CardContent>
      </Card>
    </div>
  );
}
