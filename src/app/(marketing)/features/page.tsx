import type { Metadata } from "next";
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
  Smartphone,
  ArrowRight,
  Check,
} from "lucide-react";
import {
  Container,
  Section,
  SectionHeading,
} from "@/components/marketing/primitives";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Features | StorePilot",
  description:
    "Every StorePilot capability, organised by the job it does. POS, inventory, customers, payments, multi-branch, reports, automation, and more. Built for African storefronts.",
};

type Capability = {
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  category: string;
  title: string;
  blurb: string;
  bullets: string[];
};

const capabilities: Capability[] = [
  {
    id: "pos",
    category: "Sales",
    icon: Receipt,
    title: "POS Terminal",
    blurb:
      "A checkout designed for the realities of African retail: fast, simple, and unflinching when the network drops.",
    bullets: [
      "Sub-3-second average checkout, even on entry-level hardware",
      "Touch and keyboard friendly with configurable quick-keys",
      "Find any product by typing part of its name or category",
      "Holds, layaways, splits, partial payments, and store credit",
      "Receipt re-print, email, and SMS straight from the terminal",
    ],
  },
  {
    id: "orders",
    category: "Sales",
    icon: ShoppingCart,
    title: "Orders & returns",
    blurb:
      "Every sale, return, void, and refund is matched to its original receipt: fully auditable, fully reversible.",
    bullets: [
      "Walk-in and named-customer orders side by side",
      "Returns and refunds linked to the original sale automatically",
      "Manager-approval rules for voids, discounts, and refunds above a threshold",
      "Tip handling, service charge, and rounding rules configurable per branch",
      "End-of-day blind close with float tracking and discrepancy reporting",
    ],
  },
  {
    id: "inventory",
    category: "Stock & supply",
    icon: Boxes,
    title: "Inventory",
    blurb:
      "Variants, batches, units of measure, and supplier-grade purchasing, built for catalogues that actually grow.",
    bullets: [
      "Variants, sizes, colours, batches, and units of measure (UoM)",
      "Batch + expiry tracking with first-expiry-first-out picking",
      "Low-stock alerts with auto-reorder draft to your supplier",
      "Goods receipt notes (GRN), purchase orders, and supplier returns",
      "Stocktakes with mobile counting and variance reconciliation",
      "Bulk price updates, cost recalculation, and supplier price lists",
    ],
  },
  {
    id: "customers",
    category: "Customers",
    icon: Users,
    title: "Customers",
    blurb:
      "A CRM tuned for the storefront: profiles, loyalty, credit limits, and a purchase history that lives where your staff already work.",
    bullets: [
      "Customer profiles with phone, email, and segmentation",
      "Loyalty points, tiers, and redemption, with configurable rules per program",
      "Store credit and credit limits with outstanding-balance tracking",
      "Full purchase history surfaced inside the POS, not buried in a separate app",
      "Bulk import from CSV; bulk export to your accounting system",
    ],
  },
  {
    id: "branches",
    category: "Operations",
    icon: Building2,
    title: "Multi-branch",
    blurb:
      "Run Osu, Tema, Kumasi, and beyond from one console, with branch-scoped permissions and clean roll-up reporting.",
    bullets: [
      "Branch-scoped products, prices, stock, customers, and reports",
      "Inter-branch stock transfers with sender/receiver acceptance flow",
      "Central catalogue with regional overrides for price and availability",
      "Roll-up P&L across the organisation, drill down to a single till",
      "Per-branch staff RBAC: cashiers, managers, and regional ops",
    ],
  },
  {
    id: "reports",
    category: "Reporting",
    icon: BarChart3,
    title: "Reports & analytics",
    blurb:
      "Today's numbers, yesterday's trends, this quarter's outlook, all real-time, all exportable.",
    bullets: [
      "Real-time KPIs on the overview dashboard, live as sales happen",
      "Customisable per-role dashboards and pinned reports",
      "Branch, category, supplier, staff, and customer-level drill-downs",
      "Inventory valuation, financial summary, and audit-ready close reports",
      "PDF, CSV, and Excel export for every report",
    ],
  },
  {
    id: "staff",
    category: "Operations",
    icon: UserCog,
    title: "Staff & shifts",
    blurb:
      "Roles, granular permissions, shift opens and closes with cash counts: the basics of running a tight floor, done well.",
    bullets: [
      "Granular RBAC: discounts, voids, refunds, settings, audit log",
      "PIN-based POS login per cashier; email + password for back office",
      "Shift open/close with cash counts and variance flagging",
      "Time clock with clock-in, breaks, and shift summary",
      "Per-employee sales, voids, discounts, and tip reporting",
    ],
  },
  {
    id: "invoices",
    category: "Documents",
    icon: ClipboardList,
    title: "Invoices",
    blurb:
      "B2B-ready invoicing with the Ghanaian levies built in: VAT, NHIL, GETFund, and the COVID levy, calculated correctly out of the box.",
    bullets: [
      "GRA-style invoice numbering and tax breakdown",
      "Recurring invoices for retainer or subscription customers",
      "Email delivery with PDF attachment, plus printable A4 layout",
      "Quotes and proformas convertible to invoices in one click",
      "Customer-level credit terms, ageing, and statements",
    ],
  },
  {
    id: "payments",
    category: "Payments",
    icon: Wallet,
    title: "Payments",
    blurb:
      "MoMo, M-Pesa, Paystack, card, cash, store credit, and split tender, all reconciled to the order the moment the customer pays.",
    bullets: [
      "MTN MoMo, Vodafone Cash, AirtelTigo Money, M-Pesa",
      "Paystack and Flutterwave for card processing",
      "Split tender: combine MoMo + cash + store credit on one order",
      "Automatic reconciliation via Paystack / Flutterwave / MoMo webhooks",
      "Refund to the original payment source, not just cash",
    ],
  },
  {
    id: "automation",
    category: "Operations",
    icon: CalendarClock,
    title: "Automation",
    blurb:
      "Reorder rules, expiry alerts, scheduled reports, manager approvals, daily backups: the busywork that eats your evenings, done automatically.",
    bullets: [
      "Trigger library: stock thresholds, expiry windows, time-based schedules",
      "Outcome library: draft PO, alert staff, email report, require approval",
      "WhatsApp, email, and SMS notifications",
      "Webhooks for any custom integration you build",
      "Every automation run is audit-logged with inputs and outputs",
    ],
  },
  {
    id: "documents",
    category: "Documents",
    icon: FileText,
    title: "Quotes, GRNs & delivery notes",
    blurb:
      "Generate the paperwork your business already runs on, directly from the data your POS already has.",
    bullets: [
      "Quotes and proformas with one-click conversion to sale or invoice",
      "Goods received notes (GRNs) and delivery notes for purchasing flow",
      "Custom templates per document type, per branch",
      "Branded printable PDFs, email delivery, and signature capture",
    ],
  },
  {
    id: "admin",
    category: "Operations",
    icon: Settings2,
    title: "Admin & audit",
    blurb:
      "Org-wide settings, a tamper-evident audit trail, and the support tools your team needs when something goes sideways.",
    bullets: [
      "Tamper-evident audit log of every action, actor, branch, IP, and device",
      "Org-wide settings: tax rules, payment methods, receipt template",
      "Support impersonation (with full audit trail) for safe customer support",
      "Data export, account deactivation, and GDPR-style data requests",
    ],
  },
  {
    id: "mobile",
    category: "Sales",
    icon: Smartphone,
    title: "Mobile POS",
    blurb:
      "The same StorePilot on a tablet or phone, for queue-busting, field sales, and shops that don't fit a desktop terminal.",
    bullets: [
      "Native-feeling experience on Android tablets and phones",
      "Bluetooth receipt printer support",
      "Full offline mode: sales queue locally and sync when reconnected",
      "Manager dashboard on mobile so owners can run the shop from anywhere",
    ],
  },
];

const categories = [
  "Sales",
  "Customers",
  "Stock & supply",
  "Payments",
  "Operations",
  "Reporting",
  "Documents",
];

export default function FeaturesPage() {
  return (
    <>
      <Section className="pb-12">
        <Container>
          <SectionHeading
            eyebrow="Features"
            title="Every capability, organised by the job it does."
            description="StorePilot replaces the spreadsheet-and-WhatsApp stack most storefronts cobble together. This is the full set. Pick what matters to your business today, turn the rest on as you grow."
          />

          {/* Category nav — anchor jumps to each section. Solid borders, no pills. */}
          <nav
            aria-label="Feature categories"
            className="mx-auto mt-10 flex max-w-3xl flex-wrap items-center justify-center gap-x-6 gap-y-2 border-y border-border py-4 text-sm"
          >
            {categories.map((cat) => (
              <Link
                key={cat}
                href={`#cat-${slugify(cat)}`}
                className="font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {cat}
              </Link>
            ))}
          </nav>
        </Container>
      </Section>

      {categories.map((category) => {
        const caps = capabilities.filter((c) => c.category === category);
        if (caps.length === 0) return null;
        return (
          <Section
            key={category}
            id={`cat-${slugify(category)}`}
            tone="default"
            className="border-t border-border py-16 sm:py-20"
          >
            <Container size="wide">
              <h2 className="mb-10 text-xs font-semibold uppercase tracking-[0.2em] text-primary">
                {category}
              </h2>
              <div className="grid gap-px overflow-hidden rounded-md border border-border bg-border md:grid-cols-2">
                {caps.map((cap) => (
                  <CapabilityBlock key={cap.id} cap={cap} />
                ))}
              </div>
            </Container>
          </Section>
        );
      })}

      {/* Final CTA */}
      <Section className="border-t border-border">
        <Container size="narrow">
          <div className="rounded-md border border-border bg-card p-10 text-center sm:p-14">
            <h2 className="text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Ready to see it on your own data?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-pretty text-muted-foreground sm:text-lg">
              Start free with a single branch, or book a guided demo and we&apos;ll
              walk you through the modules that match your operation.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/register">
                  Start free
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/demo">Book a guided demo</Link>
              </Button>
            </div>
          </div>
        </Container>
      </Section>
    </>
  );
}

function CapabilityBlock({ cap }: { cap: Capability }) {
  const Icon = cap.icon;
  return (
    <article id={cap.id} className="scroll-mt-24 bg-background p-8">
      <div className="flex items-start gap-4">
        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-sm bg-primary/10 text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-foreground">{cap.title}</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {cap.blurb}
          </p>
        </div>
      </div>

      <ul className="mt-6 space-y-2.5">
        {cap.bullets.map((b) => (
          <li key={b} className="flex items-start gap-2.5 text-sm text-foreground/85">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={2.5} />
            <span>{b}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
