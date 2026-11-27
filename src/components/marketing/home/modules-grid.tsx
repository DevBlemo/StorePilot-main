import Link from "next/link";
import {
  Receipt,
  Boxes,
  Users,
  ShoppingCart,
  BarChart3,
  Building2,
  UserCog,
  ClipboardList,
  Wallet,
  CalendarClock,
  FileText,
  Settings2,
  ArrowUpRight,
} from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";

type Module = {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  blurb: string;
  href: string;
  highlights: string[];
};

const modules: Module[] = [
  {
    icon: Receipt,
    title: "POS Terminal",
    blurb:
      "Sub-3-second checkout with smart product search and split tender.",
    href: "/features#pos",
    highlights: ["Touch & keyboard", "Offline-first", "Quick-keys"],
  },
  {
    icon: Boxes,
    title: "Inventory",
    blurb:
      "Variants, batches, units of measure, low-stock alerts and supplier-grade purchasing.",
    href: "/features#inventory",
    highlights: ["Multi-variant", "Batch + expiry", "Auto reorder"],
  },
  {
    icon: ShoppingCart,
    title: "Orders & sales",
    blurb:
      "Walk-ins, holds, layaways, returns, refunds: every transaction matched to its receipt.",
    href: "/features#orders",
    highlights: ["Holds & layaway", "Returns", "Receipt re-print"],
  },
  {
    icon: Users,
    title: "Customers",
    blurb:
      "A CRM tuned for the storefront: profiles, loyalty, credit limits and purchase history.",
    href: "/features#customers",
    highlights: ["Loyalty", "Store credit", "Bulk import"],
  },
  {
    icon: Building2,
    title: "Multi-branch",
    blurb:
      "Operate Osu, Tema, Kumasi and beyond from one console, with branch-scoped permissions.",
    href: "/features#branches",
    highlights: ["Stock transfers", "Branch P&L", "Roll-up reports"],
  },
  {
    icon: BarChart3,
    title: "Reports & analytics",
    blurb:
      "Today's numbers, yesterday's trends, this quarter's outlook: all real-time, all exportable.",
    href: "/features#reports",
    highlights: ["Live KPIs", "Custom views", "PDF + CSV export"],
  },
  {
    icon: UserCog,
    title: "Staff & shifts",
    blurb:
      "Roles, granular permissions, shift open/close with cash counts and discrepancy logs.",
    href: "/features#staff",
    highlights: ["RBAC", "Shift reports", "Time tracking"],
  },
  {
    icon: ClipboardList,
    title: "Invoices",
    blurb:
      "B2B-ready invoices with VAT, NHIL, GETFund and other Ghanaian levies. Print or email.",
    href: "/features#invoices",
    highlights: ["GRA-style", "Recurring", "Email + print"],
  },
  {
    icon: Wallet,
    title: "Payments",
    blurb:
      "MoMo, M-Pesa, Paystack, card, cash and store credit. Split tender. Refund to source.",
    href: "/features#payments",
    highlights: ["MoMo + M-Pesa", "Paystack", "Split tender"],
  },
  {
    icon: CalendarClock,
    title: "Automation",
    blurb:
      "Scheduled reports, auto-reorder rules, expiry alerts, daily backups: set once, run forever.",
    href: "/features#automation",
    highlights: ["Triggers", "Schedules", "Webhooks"],
  },
  {
    icon: FileText,
    title: "Documents",
    blurb:
      "Quotes, proformas, delivery notes, GRNs, generated from the same data your POS already has.",
    href: "/features#documents",
    highlights: ["Quotes", "GRN", "Delivery notes"],
  },
  {
    icon: Settings2,
    title: "Admin & audit",
    blurb:
      "Org-wide settings, complete audit trail, impersonation for support, and SOC-style controls.",
    href: "/features#admin",
    highlights: ["Audit log", "RBAC", "Support tools"],
  },
];

export function ModulesGrid() {
  return (
    <Section id="modules" tone="muted">
      <Container size="wide">
        <SectionHeading
          eyebrow="Modules"
          title="Twelve focused modules. One unified system."
          description="Use what you need today; turn on what you need tomorrow. Every module shares the same data model, so growth never means migration."
        />
        <div className="mt-14 grid gap-px overflow-hidden rounded-md border border-border bg-border md:grid-cols-2 lg:grid-cols-3">
          {modules.map((m) => (
            <Link
              key={m.title}
              href={m.href}
              className="group relative flex flex-col gap-3 bg-background p-6 transition-colors hover:bg-muted/30"
            >
              <div className="flex items-start justify-between">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-sm bg-primary/10 text-primary">
                  <m.icon className="h-5 w-5" />
                </span>
                <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
              </div>
              <h3 className="text-base font-semibold text-foreground">
                {m.title}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {m.blurb}
              </p>
              <ul className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                {m.highlights.map((h, i) => (
                  <li key={h} className="inline-flex items-center gap-1.5">
                    {i > 0 ? <span aria-hidden className="text-border">·</span> : null}
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </Link>
          ))}
        </div>
      </Container>
    </Section>
  );
}
