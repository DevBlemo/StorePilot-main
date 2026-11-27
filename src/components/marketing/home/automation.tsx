import { Workflow, Zap, MailCheck, RefreshCw, Bell, FileDown } from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
  GradientText,
} from "@/components/marketing/primitives";

const triggers = [
  { when: "Stock falls below threshold", then: "Draft purchase order", icon: RefreshCw },
  { when: "Item expires within 30 days", then: "Alert branch manager", icon: Bell },
  { when: "Daily close completes", then: "Email Z-report to head office", icon: MailCheck },
  { when: "Sale exceeds GH₵ 5,000", then: "Notify accounts on WhatsApp", icon: Zap },
  { when: "Top-of-week, Monday 06:00", then: "Generate weekly sales pack", icon: FileDown },
  { when: "Discount over 15% applied", then: "Require manager approval", icon: Workflow },
];

export function Automation() {
  return (
    <Section id="automation">
      <Container size="wide">
        <div className="grid gap-16 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-5">
            <SectionHeading
              align="left"
              eyebrow="Automation"
              title={
                <>
                  Set it once.{" "}
                  <GradientText>Let StorePilot run it.</GradientText>
                </>
              }
              description="Reorder rules, expiry alerts, scheduled reports, manager approvals, daily backups: the busywork that eats your evenings, done automatically and audited end-to-end."
            />
            <div className="mt-8 grid grid-cols-3 gap-4 border-t border-border pt-6 text-sm">
              {[
                { k: "120+", v: "built-in triggers" },
                { k: "Any", v: "schedule or webhook" },
                { k: "100%", v: "audit-logged" },
              ].map((s) => (
                <div key={s.v}>
                  <div className="text-xl font-semibold text-foreground">{s.k}</div>
                  <div className="mt-1 text-xs leading-snug text-muted-foreground">
                    {s.v}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="overflow-hidden rounded-md border border-border bg-card shadow-sm">
              <div className="flex items-center justify-between border-b border-border bg-muted/60 px-5 py-3">
                <p className="text-sm font-semibold text-foreground">
                  Workflows · always-on
                </p>
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                  <span aria-hidden className="inline-block h-1.5 w-1.5 bg-emerald-600" />
                  6 active
                </span>
              </div>
              <ul className="divide-y divide-border">
                {triggers.map((t) => (
                  <li
                    key={t.when}
                    className="grid grid-cols-12 items-center gap-3 px-5 py-4"
                  >
                    <div className="col-span-12 sm:col-span-5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        When
                      </p>
                      <p className="mt-1 text-sm font-medium text-foreground">
                        {t.when}
                      </p>
                    </div>
                    <div className="col-span-2 hidden items-center justify-center sm:flex">
                      <svg viewBox="0 0 24 12" className="h-3 w-8 text-primary">
                        <path
                          d="M0 6 L18 6"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeDasharray="3 3"
                        />
                        <path d="M18 2 L24 6 L18 10 Z" fill="currentColor" />
                      </svg>
                    </div>
                    <div className="col-span-12 sm:col-span-5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Then
                      </p>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-sm bg-primary/10 text-primary">
                          <t.icon className="h-3.5 w-3.5" />
                        </span>
                        <p className="text-sm font-medium text-foreground">
                          {t.then}
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </Container>
    </Section>
  );
}
