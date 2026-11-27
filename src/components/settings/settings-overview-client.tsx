"use client";

import Link from "next/link";
import {
  UserRound,
  Building2,
  MapPin,
  CreditCard,
  Palette,
  Bell,
  History,
  Download,
  Gift,
  ReceiptText,
  type LucideIcon,
  ChevronRight,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { usePermissions } from "@/hooks/use-permissions";
import { useAuthStore } from "@/stores/auth-store";
import { useCapabilities } from "@/lib/capabilities/hooks";
import { asBoolean } from "@/lib/capabilities/types";
import type { CapabilityKey } from "@/lib/capabilities/keys";
import { LOYALTY_ENABLED } from "@/lib/loyalty/status";

type SettingCard = {
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
  permission: string | null;
  /** Hidden when the plan doesn't include it. */
  capability?: CapabilityKey;
};

type Section = {
  title: string;
  description: string;
  items: SettingCard[];
};

// Staff, roles, categories, suppliers and purchase orders used to be
// repeated here; they live in their own sections (Staff, Products) now.
// The Features page (switches that changed nothing) is gone.
const SECTIONS: Section[] = [
  {
    title: "Your business",
    description: "How your business appears to staff and customers",
    items: [
      {
        href: "/organisation",
        title: "Business details",
        description: "Name, tax, receipts, and policies",
        icon: Building2,
        permission: "manage_features",
      },
      {
        href: "/settings/branches",
        title: "Branches",
        description: "Your shops and their own settings",
        icon: MapPin,
        permission: "manage_features",
      },
      {
        href: "/settings/appearance",
        title: "Appearance",
        description: "Theme, logo, brand colours, and display name",
        icon: Palette,
        permission: "manage_features",
      },
      {
        href: "/settings/invoice-template",
        title: "Invoice design",
        description: "What your invoices look like",
        icon: ReceiptText,
        permission: "manage_features",
        capability: "invoicing.custom_template",
      },
      // Loyalty is switched off for now (src/lib/loyalty/status.ts).
      ...(LOYALTY_ENABLED
        ? [
            {
              href: "/settings/loyalty",
              title: "Loyalty",
              description: "Points customers earn and redeem",
              icon: Gift,
              permission: "manage_features",
              capability: "loyalty.program" as CapabilityKey,
            },
          ]
        : []),
      {
        href: "/settings/notifications",
        title: "Notifications",
        description: "Low-stock alerts and daily summary emails",
        icon: Bell,
        permission: "manage_features",
      },
    ],
  },
  {
    title: "Account",
    description: "Your login, your plan, and your data",
    items: [
      {
        href: "/profile",
        title: "Your profile",
        description: "Name, photo, phone, password, and email",
        icon: UserRound,
        permission: null,
      },
      {
        href: "/settings/billing",
        title: "Subscription",
        description: "Your plan, limits, and payments",
        icon: CreditCard,
        permission: "manage_features",
      },
      {
        href: "/settings/audit-log",
        title: "Activity log",
        description: "Who changed what, and when",
        icon: History,
        permission: "manage_features",
      },
      {
        href: "/settings/data-export",
        title: "Export data",
        description: "Download products, customers, and orders",
        icon: Download,
        permission: "bo_manage_items",
      },
    ],
  },
];

export function SettingsOverviewClient() {
  const { hasBo, isLoading } = usePermissions();
  const user = useAuthStore((s) => s.user);
  const organisation = useAuthStore((s) => s.organisation);
  const { data: capabilities } = useCapabilities();
  const onPlan = (key?: CapabilityKey) =>
    !key || !capabilities || (capabilities[key] ? asBoolean(capabilities[key]) : false);

  if (isLoading) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Changes apply to{" "}
          <span className="font-medium text-foreground">
            {organisation?.name ?? "your organisation"}
          </span>
          .
        </p>
      </div>

      {SECTIONS.map((section) => {
        const visible = section.items.filter(
          (item) =>
            (item.permission === null || hasBo(item.permission)) &&
            onPlan(item.capability)
        );
        if (visible.length === 0) return null;

        return (
          <section key={section.title} className="space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                {section.title}
              </h2>
              <p className="text-xs text-muted-foreground">
                {section.description}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((item) => (
                <Link
                  key={item.title + item.href}
                  href={item.href}
                  className="group"
                >
                  <Card className="h-full transition-colors hover:border-primary/40 hover:bg-accent/30">
                    <CardContent className="flex items-start gap-3 p-4">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                        <item.icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-foreground">
                            {item.title}
                          </p>
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-opacity lg:opacity-0 lg:group-hover:opacity-100" />
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                          {item.description}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        );
      })}

      {user && (
        <p className="pt-2 text-xs text-muted-foreground">
          Signed in as {user.first_name} {user.last_name} · {user.email}
        </p>
      )}
    </div>
  );
}
