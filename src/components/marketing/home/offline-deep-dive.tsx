import { WifiOff, Wifi, Database, RefreshCw, ShieldCheck } from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
  GradientText,
  CheckBullet,
} from "@/components/marketing/primitives";

export function OfflineDeepDive() {
  return (
    <Section id="offline">
      <Container size="wide">
        <div className="grid gap-16 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-5">
            <SectionHeading
              align="left"
              eyebrow="Offline-first"
              title={
                <>
                  When the network drops,{" "}
                  <GradientText>your business doesn&apos;t.</GradientText>
                </>
              }
              description="Every sale, return, and stock change is recorded locally first. The moment connectivity returns, StorePilot reconciles automatically, with conflict-free merging across all your terminals."
            />

            <ul className="mt-8 space-y-3">
              <CheckBullet>
                <span className="font-medium text-foreground">IndexedDB on every device</span>{" "}
                keeps sales, products, customers and prices always available locally.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">Conflict-free sync</span>{" "}
                using CRDT-style merging, with no duplicate orders and no lost stock counts.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">Background reconciliation</span>{" "}
                pushes queued transactions the moment 3G or Wi-Fi returns.
              </CheckBullet>
              <CheckBullet>
                <span className="font-medium text-foreground">Per-device audit log</span>{" "}
                so you can prove exactly what happened, even after a 4-hour blackout.
              </CheckBullet>
            </ul>

            <div className="mt-8 grid grid-cols-3 gap-4 border-t border-border pt-6 text-sm">
              {[
                { k: "0", v: "lost sales when offline" },
                { k: "12h+", v: "of operation without internet" },
                { k: "<60s", v: "to fully reconcile" },
              ].map((s) => (
                <div key={s.v}>
                  <div className="text-xl font-semibold text-foreground">
                    {s.k}
                  </div>
                  <div className="mt-1 text-xs leading-snug text-muted-foreground">
                    {s.v}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Visual: device-network-cloud flow */}
          <div className="relative lg:col-span-7">
            <div className="relative overflow-hidden rounded-md border border-border bg-card p-6 shadow-sm sm:p-10">
              <div className="relative grid items-center gap-6 sm:grid-cols-[1fr_auto_1fr]">
                {/* Device card */}
                <DeviceCard />

                {/* Arrow */}
                <div className="flex flex-col items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-primary text-primary-foreground">
                    <RefreshCw className="h-4 w-4" />
                  </div>
                  <div className="hidden text-[10px] font-semibold uppercase tracking-wider text-muted-foreground sm:block">
                    Sync
                  </div>
                </div>

                {/* Cloud card */}
                <CloudCard />
              </div>

              {/* Activity log */}
              <div className="relative mt-8 rounded-sm border border-border bg-background p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">
                    Sync queue
                  </p>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                    <span aria-hidden className="inline-block h-1.5 w-1.5 bg-emerald-600" />
                    Reconciling
                  </span>
                </div>
                <ul className="mt-3 divide-y divide-border text-xs">
                  {[
                    ["Sale #1248", "MoMo · GH₵ 247.00", "Queued"],
                    ["Stock adj. Maltina 33cl", "−4 units · Tema", "Queued"],
                    ["Sale #1247", "Cash · GH₵ 82.50", "Synced"],
                    ["Return #R-091", "Card · GH₵ 36.00", "Synced"],
                  ].map(([title, meta, status]) => (
                    <li
                      key={title}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-semibold text-foreground">
                          {title}
                        </span>
                        <span className="text-muted-foreground"> · {meta}</span>
                      </span>
                      <span
                        className={
                          "rounded-sm px-2 py-0.5 text-[10px] font-semibold " +
                          (status === "Synced"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-800")
                        }
                      >
                        {status}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </Container>
    </Section>
  );
}

function DeviceCard() {
  return (
    <div className="relative rounded-sm border border-border bg-background p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-foreground">
          Tema · Terminal 02
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-sm bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
          <WifiOff className="h-3 w-3" /> Offline
        </span>
      </div>
      <div className="mt-3 rounded-sm border border-border bg-muted/40 p-3">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
          Local store
        </p>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          {[
            { l: "Sales", v: "12" },
            { l: "Products", v: "2.4k" },
            { l: "Customers", v: "892" },
          ].map((s) => (
            <div
              key={s.l}
              className="rounded-sm border border-border bg-background px-2 py-2"
            >
              <div className="text-sm font-semibold text-foreground">
                {s.v}
              </div>
              <div className="text-[10px] text-muted-foreground">{s.l}</div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2 text-[10px] text-muted-foreground">
          <Database className="h-3 w-3" />
          IndexedDB · 14.2 MB cached
        </div>
      </div>
    </div>
  );
}

function CloudCard() {
  return (
    <div className="relative rounded-sm border border-border bg-background p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-foreground">
          StorePilot Cloud
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-sm bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
          <Wifi className="h-3 w-3" /> Online
        </span>
      </div>
      <div className="mt-3 space-y-2">
        {[
          { icon: ShieldCheck, label: "Row-level security" },
          { icon: Database, label: "Encrypted at rest" },
          { icon: RefreshCw, label: "Real-time sync" },
        ].map((r) => (
          <div
            key={r.label}
            className="flex items-center gap-2 rounded-sm border border-border bg-muted/40 px-3 py-2 text-xs"
          >
            <r.icon className="h-3.5 w-3.5 text-primary" />
            <span className="text-foreground">{r.label}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-sm border border-dashed border-border bg-background p-2 text-center text-[10px] text-muted-foreground">
        12 records pending · 4 reconciled · 0 conflicts
      </div>
    </div>
  );
}
