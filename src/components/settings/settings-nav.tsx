"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronLeft,
  LayoutGrid,
  Palette,
  Building2,
  CreditCard,
  Bell,
  History,
  Download,
  Gift,
  ReceiptText,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useCapabilities } from "@/lib/capabilities/hooks";
import { asBoolean } from "@/lib/capabilities/types";
import type { CapabilityKey } from "@/lib/capabilities/keys";
import { LOYALTY_ENABLED } from "@/lib/loyalty/status";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  capability?: CapabilityKey;
};

const items: NavItem[] = [
  { href: "/settings", label: "All settings", icon: LayoutGrid, exact: true },
  { href: "/settings/branches", label: "Branches", icon: Building2 },
  { href: "/settings/appearance", label: "Appearance", icon: Palette },
  { href: "/settings/invoice-template", label: "Invoice design", icon: ReceiptText, capability: "invoicing.custom_template" },
  ...(LOYALTY_ENABLED
    ? [{ href: "/settings/loyalty", label: "Loyalty", icon: Gift, capability: "loyalty.program" as CapabilityKey }]
    : []),
  { href: "/settings/notifications", label: "Notifications", icon: Bell },
  { href: "/settings/billing", label: "Subscription", icon: CreditCard },
  { href: "/settings/audit-log", label: "Activity log", icon: History },
  { href: "/settings/data-export", label: "Export data", icon: Download },
];

export function SettingsNav() {
  const pathname = usePathname();
  const { data: capabilities } = useCapabilities();
  const visible = items.filter(
    (i) =>
      !i.capability ||
      !capabilities ||
      (capabilities[i.capability] ? asBoolean(capabilities[i.capability]!) : false)
  );

  return (
    <nav className="flex flex-col gap-1">
      {visible.map(({ href, label, icon: Icon, exact }) => {
        const isActive = exact
          ? pathname === href
          : pathname === href || pathname.startsWith(href + "/");
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              isActive
                ? "bg-accent text-brand-text"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Phones get the All settings grid instead of the stacked menu, so each
 * settings page needs a way back to it.
 */
export function SettingsBackLink() {
  const pathname = usePathname();
  if (pathname === "/settings") return null;
  return (
    <Link
      href="/settings"
      className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground lg:hidden"
    >
      <ChevronLeft className="h-4 w-4" />
      Settings
    </Link>
  );
}
