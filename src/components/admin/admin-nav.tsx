"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  LayoutDashboard,
  Layers,
  Package2,
  Users,
  User,
  Building2,
  KeyRound,
  ScrollText,
  Mail,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { adminPath } from "@/lib/admin/paths";

// Defined inside the client component so the icons (React components,
// not plain data) never cross the server→client boundary. Static menu —
// no need to make it configurable from the layout.
const NAV_ITEMS = [
  { href: adminPath(), label: "Overview", icon: LayoutDashboard },
  { href: adminPath("/activity"), label: "Activity", icon: Activity },
  { href: adminPath("/organisations"), label: "Organisations", icon: Building2 },
  { href: adminPath("/users"), label: "Users", icon: User },
  { href: adminPath("/subscriptions"), label: "Subscriptions", icon: Users },
  { href: adminPath("/plans"), label: "Plans", icon: Layers },
  { href: adminPath("/capabilities"), label: "Capabilities", icon: Package2 },
  { href: adminPath("/overrides"), label: "Overrides", icon: KeyRound },
  { href: adminPath("/messages"), label: "Enquiries", icon: Mail },
  { href: adminPath("/audit"), label: "Admin audit log", icon: ScrollText },
] as const;

export function AdminNav({ unreadCount = 0 }: { unreadCount?: number } = {}) {
  const pathname = usePathname();

  return (
    <nav className="space-y-1 p-2">
      {NAV_ITEMS.map((item) => {
        // Overview matches exactly; nested routes match by prefix.
        const isActive =
          item.href === adminPath()
            ? pathname === adminPath()
            : pathname === item.href || pathname.startsWith(item.href + "/");
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              isActive
                ? "bg-primary text-primary-foreground"
                : "text-foreground hover:bg-accent hover:text-accent-foreground"
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{item.label}</span>
            {/* Unread enquiries are the one thing in this menu that arrives
                on its own schedule, so it is the one thing that needs to
                announce itself without being visited. */}
            {item.href === adminPath("/messages") && unreadCount > 0 && (
              <span
                className="ml-auto rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-primary-foreground"
                aria-label={`${unreadCount} unread`}
              >
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
