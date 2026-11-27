import { ShieldCheck, Lock, KeyRound, Users, FileCheck2, Server, Smartphone, Eye } from "lucide-react";
import {
  Container,
  Section,
  GradientText,
} from "@/components/marketing/primitives";

const pillars = [
  {
    icon: Lock,
    title: "Encrypted everywhere",
    body: "TLS 1.3 in transit, AES-256 at rest. Backups are encrypted and geo-redundant.",
  },
  {
    icon: ShieldCheck,
    title: "Row-level isolation",
    body: "Multi-tenant by design, so your data is provably inaccessible to any other org.",
  },
  {
    icon: KeyRound,
    title: "Multi-factor everything",
    body: "TOTP and WebAuthn for staff and admins. Required for sensitive roles by default.",
  },
  {
    icon: Users,
    title: "Granular RBAC",
    body: "Roles down to the action: voids, discounts, refunds, settings, audit log access.",
  },
  {
    icon: Eye,
    title: "Tamper-evident audit log",
    body: "Every action recorded with actor, branch, IP and device. Exportable for auditors.",
  },
  {
    icon: FileCheck2,
    title: "Compliance-aligned",
    body: "GDPR & Ghana DPA, PCI-DSS scope minimization, SOC 2 program in progress.",
  },
  {
    icon: Server,
    title: "Daily verified backups",
    body: "Point-in-time recovery to any moment in the last 30 days, with monthly restore drills.",
  },
  {
    icon: Smartphone,
    title: "Device trust",
    body: "Approve and revoke individual terminals and tablets from the admin console.",
  },
];

export function Security() {
  return (
    <Section id="security" tone="inverted" className="bg-foreground text-background">
      <Container size="wide">
        <div className="grid gap-16 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-5">
            <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary before:inline-block before:h-px before:w-6 before:bg-primary">
              <ShieldCheck className="h-3.5 w-3.5" />
              Security &amp; reliability
            </span>
            <h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight sm:text-4xl lg:text-[2.75rem] lg:leading-[1.1]">
              <GradientText>Enterprise-grade trust</GradientText>, baked in
              from day one.
            </h2>
            <p className="mt-4 text-pretty text-base leading-relaxed text-background/70 sm:text-lg">
              StorePilot was built for businesses that can&apos;t afford a bad
              security day. Every layer (devices, network, database, audit
              trail) is hardened by default, not as an upsell.
            </p>

            <dl className="mt-10 grid grid-cols-3 gap-4 border-t border-white/10 pt-6">
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-background/60">
                  Uptime SLA
                </dt>
                <dd className="mt-1 text-xl font-semibold sm:text-2xl">99.98%</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-background/60">
                  RTO
                </dt>
                <dd className="mt-1 text-xl font-semibold sm:text-2xl">&lt; 1h</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-background/60">
                  RPO
                </dt>
                <dd className="mt-1 text-xl font-semibold sm:text-2xl">&lt; 5m</dd>
              </div>
            </dl>
          </div>

          <div className="lg:col-span-7">
            <div className="grid gap-px overflow-hidden rounded-md border border-white/10 bg-white/10 sm:grid-cols-2">
              {pillars.map((p) => (
                <div
                  key={p.title}
                  className="bg-foreground p-6 transition-colors hover:bg-white/5"
                >
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-sm bg-primary/15 text-primary">
                    <p.icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold">{p.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-background/70">
                    {p.body}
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
