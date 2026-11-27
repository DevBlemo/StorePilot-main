import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ToggleLeft } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { CreateCapabilityDialog } from "@/components/admin/create-capability-dialog";
import { CapabilityRow } from "@/components/admin/capability-row";
import type { Capability } from "@/types/database";

export default async function AdminCapabilitiesPage() {
  const { supabase } = await requirePlatformAdmin();

  const { data: capabilities } = await supabase
    .from("capabilities")
    .select("*")
    .order("category", { ascending: true })
    .order("sort_order", { ascending: true });

  const list = (capabilities as Capability[] | null) ?? [];

  // Group by category for the table layout.
  const grouped: Record<string, Capability[]> = {};
  for (const c of list) {
    const cat = c.category ?? "general";
    (grouped[cat] ??= []).push(c);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Capabilities</h1>
          <p className="text-sm text-muted-foreground">
            Atomic capability catalog. Adding a row makes a capability
            resolvable platform-wide; you assign it to plans on the{" "}
            <span className="font-medium">Plans</span> page.
          </p>
        </div>
        <CreateCapabilityDialog />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">
            {list.length} capabilit{list.length === 1 ? "y" : "ies"}
          </CardTitle>
          <div className="flex gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">boolean</Badge>
            <Badge variant="outline">quota</Badge>
            <Badge variant="outline">enum</Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto"><table className="w-full min-w-3xl text-sm">
            <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
              <tr>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Capability</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Type</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Default</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Scope</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {Object.entries(grouped).map(([cat, caps]) => (
                <CategoryGroup key={cat} cat={cat} caps={caps} />
              ))}
              {list.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={<ToggleLeft />}
                      title="No capabilities yet"
                      description="Create one to get started."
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

function CategoryGroup({ cat, caps }: { cat: string; caps: Capability[] }) {
  return (
    <>
      <tr className="bg-muted/20">
        <td
          colSpan={6}
          className="px-4 py-1.5 type-label text-muted-foreground"
        >
          {cat}
        </td>
      </tr>
      {caps.map((c) => (
        <CapabilityRow key={c.key} capability={c} />
      ))}
    </>
  );
}
