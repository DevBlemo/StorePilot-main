import Link from "next/link";
import { ArrowRight, ClipboardList, LineChart, AlertTriangle } from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
  GradientText,
} from "@/components/marketing/primitives";
import { Button } from "@/components/ui/button";

export function AnalyticsShowcase() {
  return (
    <Section id="analytics" tone="muted">
      <Container size="wide">
        <SectionHeading
          eyebrow="Analytics & insights"
          title={
            <>
              Decisions backed by{" "}
              <GradientText>numbers you can trust.</GradientText>
            </>
          }
          description="Real-time dashboards, branch-level drill-downs, and alerts that point out what to look at next, not a wall of charts you'll never open."
        />

        <div className="mt-14 grid gap-6 md:grid-cols-12">
          {/* Big chart card */}
          <div className="md:col-span-8 rounded-md border border-border bg-background p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Revenue · last 12 weeks
                </p>
                <h3 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  GH₵ 1,284,920
                </h3>
                <p className="mt-1 text-xs text-emerald-700">
                  ▲ 18.4% vs. previous period
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {["Day", "Week", "Month", "Quarter"].map((t) => (
                  <span
                    key={t}
                    className={
                      "rounded-sm border px-2 py-1 " +
                      (t === "Week"
                        ? "border-primary bg-primary/10 text-primary font-semibold"
                        : "border-border text-muted-foreground")
                    }
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <RevenueChart />

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {[
                {
                  label: "Top branch",
                  value: "Osu",
                  meta: "GH₵ 412,800",
                },
                {
                  label: "Top category",
                  value: "Beverages",
                  meta: "+22.1%",
                },
                {
                  label: "Avg basket",
                  value: "GH₵ 87.40",
                  meta: "+4.2%",
                },
              ].map((c) => (
                <div
                  key={c.label}
                  className="rounded-sm border border-border bg-muted/40 p-3"
                >
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    {c.label}
                  </p>
                  <p className="mt-1 text-base font-semibold text-foreground">
                    {c.value}
                  </p>
                  <p className="text-xs text-muted-foreground">{c.meta}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Stock alert side card */}
          <div className="md:col-span-4 flex flex-col gap-6">
            <div className="relative overflow-hidden rounded-md border-l-4 border-l-primary border border-border bg-background p-6 shadow-sm">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
                <AlertTriangle className="h-3 w-3" />
                Stock alert
              </span>
              <h4 className="mt-3 text-base font-semibold text-foreground">
                Running low: Maltina 33cl
              </h4>
              <p className="mt-1 text-sm text-muted-foreground">
                Osu is down to its last 4 cartons. Tema has plenty, so a
                branch transfer covers it until the next delivery.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="rounded-sm bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                  On the restock list
                </span>
                <span className="rounded-sm bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  Branch transfer
                </span>
              </div>
            </div>

            <div className="grid gap-3">
              {[
                {
                  icon: ClipboardList,
                  title: "Restock list",
                  body: "Everything running low, in one list to reorder from.",
                },
                {
                  icon: LineChart,
                  title: "Custom dashboards",
                  body: "Pin the metrics that matter to each role.",
                },
                {
                  icon: AlertTriangle,
                  title: "Anomaly alerts",
                  body: "Catch unusual voids, discounts, or stock movements.",
                },
              ].map((f) => (
                <div
                  key={f.title}
                  className="flex items-start gap-3 rounded-sm border border-border bg-background p-4"
                >
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-primary/10 text-primary">
                    <f.icon className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      {f.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {f.body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-10 flex justify-center">
          <Button asChild variant="outline">
            <Link href="/features#reports">
              Explore the reporting suite <ArrowRight />
            </Link>
          </Button>
        </div>
      </Container>
    </Section>
  );
}

/* Stylized bar+line chart in pure SVG. */
function RevenueChart() {
  const data = [62, 70, 58, 80, 74, 92, 88, 96, 110, 102, 124, 138];
  const labels = [
    "W1", "W2", "W3", "W4", "W5", "W6", "W7", "W8", "W9", "W10", "W11", "W12",
  ];
  const max = Math.max(...data);
  const width = 720;
  const height = 220;
  const padding = { l: 28, r: 12, t: 8, b: 24 };
  const innerW = width - padding.l - padding.r;
  const innerH = height - padding.t - padding.b;
  const barW = innerW / data.length;

  const linePath = data
    .map((v, i) => {
      const x = padding.l + i * barW + barW / 2;
      const y = padding.t + innerH - (v / max) * innerH;
      return `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="mt-6 h-56 w-full"
      role="img"
      aria-label="Weekly revenue trend, last 12 weeks"
    >
      <defs>
        <linearGradient id="mkt-bar-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#6b8f1f" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#4a7a10" stopOpacity="0.7" />
        </linearGradient>
      </defs>

      {/* gridlines */}
      {[0.25, 0.5, 0.75].map((g) => (
        <line
          key={g}
          x1={padding.l}
          x2={width - padding.r}
          y1={padding.t + innerH * g}
          y2={padding.t + innerH * g}
          stroke="currentColor"
          className="text-border"
          strokeDasharray="3 4"
        />
      ))}

      {/* bars */}
      {data.map((v, i) => {
        const h = (v / max) * innerH;
        const x = padding.l + i * barW + 6;
        const y = padding.t + innerH - h;
        return (
          <rect
            key={i}
            x={x}
            y={y}
            width={barW - 12}
            height={h}
            rx={1}
            fill="url(#mkt-bar-fill)"
          />
        );
      })}

      {/* line on top */}
      <path
        d={linePath}
        fill="none"
        stroke="#4a7a10"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {data.map((v, i) => {
        const x = padding.l + i * barW + barW / 2;
        const y = padding.t + innerH - (v / max) * innerH;
        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={3}
            fill="#fff"
            stroke="#4a7a10"
            strokeWidth="1.5"
          />
        );
      })}

      {/* x labels */}
      {labels.map((l, i) => (
        <text
          key={l}
          x={padding.l + i * barW + barW / 2}
          y={height - 6}
          textAnchor="middle"
          className="fill-current text-[10px] text-muted-foreground"
        >
          {l}
        </text>
      ))}
    </svg>
  );
}
