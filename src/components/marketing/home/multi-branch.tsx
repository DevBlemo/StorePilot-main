import { Building2, ArrowRightLeft, ShieldCheck, Boxes } from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
  GradientText,
} from "@/components/marketing/primitives";

const branches = [
  { name: "Osu HQ", region: "Accra", revenue: 412800, growth: 18.4, online: true },
  { name: "Tema Industrial", region: "Greater Accra", revenue: 286100, growth: 11.2, online: true },
  { name: "Adum", region: "Kumasi", revenue: 312540, growth: 22.6, online: true },
  { name: "Takoradi Mall", region: "Western", revenue: 174200, growth: 6.4, online: true },
  { name: "Madina Annex", region: "Accra", revenue: 99360, growth: -1.8, online: false },
];

const fmt = (n: number) =>
  new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    maximumFractionDigits: 0,
  }).format(n);

const max = Math.max(...branches.map((b) => b.revenue));

export function MultiBranch() {
  return (
    <Section id="branches">
      <Container size="wide">
        <div className="grid gap-16 lg:grid-cols-12 lg:items-center">
          {/* Branches console */}
          <div className="lg:col-span-7 order-2 lg:order-1">
            <div className="overflow-hidden rounded-md border border-border bg-card shadow-sm">
              <div className="flex items-center justify-between border-b border-border bg-muted/60 px-5 py-3">
                <p className="text-sm font-semibold text-foreground">
                  Branches · This week
                </p>
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                  <span aria-hidden className="inline-block h-1.5 w-1.5 bg-primary" />
                  Live
                </span>
              </div>
              <ul className="divide-y divide-border">
                {branches.map((b) => (
                  <li
                    key={b.name}
                    className="grid grid-cols-12 items-center gap-3 px-5 py-4"
                  >
                    <div className="col-span-12 sm:col-span-4">
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            "h-2 w-2 " +
                            (b.online ? "bg-emerald-500" : "bg-amber-500")
                          }
                          aria-label={b.online ? "Online" : "Offline"}
                        />
                        <p className="text-sm font-semibold text-foreground">
                          {b.name}
                        </p>
                      </div>
                      <p className="ml-4 text-xs text-muted-foreground">
                        {b.region}
                      </p>
                    </div>
                    <div className="col-span-8 sm:col-span-5">
                      <div className="h-1.5 w-full overflow-hidden bg-muted">
                        <div
                          className="h-full bg-primary"
                          style={{ width: `${(b.revenue / max) * 100}%` }}
                        />
                      </div>
                    </div>
                    <div className="col-span-4 sm:col-span-3 text-right">
                      <p className="text-sm font-semibold text-foreground">
                        {fmt(b.revenue)}
                      </p>
                      <p
                        className={
                          "text-xs font-medium " +
                          (b.growth >= 0 ? "text-emerald-600" : "text-destructive")
                        }
                      >
                        {b.growth >= 0 ? "▲" : "▼"} {Math.abs(b.growth)}%
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="grid gap-px border-t border-border bg-border sm:grid-cols-3">
                {[
                  { label: "Total revenue", value: fmt(branches.reduce((s, b) => s + b.revenue, 0)) },
                  { label: "Active branches", value: "5 of 5" },
                  { label: "Stock transfers", value: "14 this week" },
                ].map((c) => (
                  <div key={c.label} className="bg-background px-5 py-4">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      {c.label}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {c.value}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Copy */}
          <div className="lg:col-span-5 order-1 lg:order-2">
            <SectionHeading
              align="left"
              eyebrow="Multi-branch"
              title={
                <>
                  One console.{" "}
                  <GradientText>Every branch, every region.</GradientText>
                </>
              }
              description="Open new locations in minutes. Move stock between branches without losing your audit trail. Roll up reports for the whole business, or drill into a single till."
            />

            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {[
                {
                  icon: Building2,
                  title: "Branch-scoped data",
                  body: "Every product, price, customer and report can be scoped per branch.",
                },
                {
                  icon: ArrowRightLeft,
                  title: "Stock transfers",
                  body: "Move stock between branches with full audit and acceptance flow.",
                },
                {
                  icon: Boxes,
                  title: "Central catalog",
                  body: "Manage products once, push to every branch, with regional overrides.",
                },
                {
                  icon: ShieldCheck,
                  title: "Branch RBAC",
                  body: "Restrict roles per branch: cashiers, managers, regional ops.",
                },
              ].map((f) => (
                <div
                  key={f.title}
                  className="rounded-sm border border-border bg-background p-4"
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-sm bg-primary/10 text-primary">
                    <f.icon className="h-4 w-4" />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-foreground">
                    {f.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {f.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Container>
    </Section>
  );
}
