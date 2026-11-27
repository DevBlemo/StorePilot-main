import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { PlanMatrixEditor } from "@/components/admin/plan-matrix-editor";
import { CreatePlanDialog } from "@/components/admin/create-plan-dialog";
import { EditPlanDialog } from "@/components/admin/edit-plan-dialog";
import type {
  Plan,
  Capability,
  PlanCapability,
} from "@/types/database";

export default async function AdminPlansPage() {
  const { supabase } = await requirePlatformAdmin();

  const [{ data: plans }, { data: capabilities }, { data: planCaps }] =
    await Promise.all([
      supabase
        .from("plans")
        .select("*")
        .order("sort_order", { ascending: true }),
      supabase
        .from("capabilities")
        .select("*")
        .order("category", { ascending: true })
        .order("sort_order", { ascending: true }),
      supabase.from("plan_capabilities").select("*"),
    ]);

  const planList = (plans as Plan[] | null) ?? [];
  const capList = (capabilities as Capability[] | null) ?? [];
  const matrix = (planCaps as PlanCapability[] | null) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Plans</h1>
          <p className="text-sm text-muted-foreground">
            Plan presets and the capabilities each one grants. Edit any cell to
            change a single entitlement; changes apply immediately to every org
            on that plan.
          </p>
        </div>
        <CreatePlanDialog />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Active plans</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          {planList.map((p) => (
            <div
              key={p.id}
              className="rounded-lg border border-border bg-card p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-base font-semibold">{p.label}</div>
                  <div className="text-xs text-muted-foreground">
                    code: <span className="font-mono">{p.code}</span>
                  </div>
                </div>
                {p.is_public ? (
                  <Badge variant="secondary">public</Badge>
                ) : (
                  <Badge variant="outline">internal</Badge>
                )}
              </div>
              <div className="mt-3 text-xs text-muted-foreground">
                {p.monthly_price_cents
                  ? `${p.currency} ${(p.monthly_price_cents / 100).toLocaleString()}/mo`
                  : "Pricing not set"}
              </div>
              <EditPlanDialog plan={p} />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Capability matrix</CardTitle>
          <p className="text-xs text-muted-foreground">
            Click a value to edit. Empty cells fall back to the capability&apos;s
            default value at resolution time. Use{" "}
            <span className="font-mono">-1</span> for unlimited quotas.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          <PlanMatrixEditor
            plans={planList}
            capabilities={capList}
            planCapabilities={matrix}
          />
        </CardContent>
      </Card>
    </div>
  );
}
