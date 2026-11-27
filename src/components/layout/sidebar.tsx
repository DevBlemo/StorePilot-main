"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Monitor, Package, Receipt, ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import {
  CustomersNavIcon,
  HomeNavIcon,
  InsightsNavIcon,
  ProfileNavIcon,
  SettingsNavIcon,
} from "@/components/ui/nav-icon";
import { BrandMark } from "@/components/brand/logo";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider,
} from "@/components/ui/tooltip";
import { useSubscription } from "@/components/providers/subscription-provider";
import { useNavSections } from "@/hooks/use-nav-sections";
import { sectionKeyForPath } from "@/lib/nav/sections";

const SECTION_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  home: HomeNavIcon,
  sales: ShoppingBag,
  products: Package,
  customers: CustomersNavIcon,
  expenses: Receipt,
  reports: InsightsNavIcon,
  staff: ProfileNavIcon,
  settings: SettingsNavIcon,
};

interface SidebarProps {
  collapsed?: boolean;
}

/**
 * Sidebar — one flat row per section, no dropdowns. A section's own pages
 * are tabs at the top of the page (SectionTabs), so the sidebar stays the
 * same short list wherever you are. Config lives in src/lib/nav/sections.ts.
 *
 * Tooltips appear only when collapsed, so each icon's name stays findable.
 */
export function Sidebar({ collapsed = false }: SidebarProps) {
  const pathname = usePathname();
  const { locked } = useSubscription();
  const sections = useNavSections();
  const activeKey = sectionKeyForPath(pathname);

  return (
    <TooltipProvider delayDuration={0}>
      <aside
        className={cn(
          "flex h-full flex-col border-r border-sidebar-border bg-sidebar-background",
          collapsed ? "w-16" : "w-60"
        )}
      >
        {/* Logo — icon stays fixed, wordmark hides when collapsed */}
        <div className="flex h-16 items-center gap-2 border-b border-sidebar-border px-4">
          <Link href="/overview" className="flex min-w-0 items-center gap-2">
            <BrandMark size={32} />
            <span
              className={cn(
                "whitespace-nowrap text-lg font-bold tracking-tight text-sidebar-foreground",
                collapsed && "hidden"
              )}
            >
              Store<span className="text-primary">Pilot</span>
            </span>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto overflow-x-hidden p-2 scrollbar-thin">
          <ul className="space-y-1">
            {sections.map((section, i) => (
              <li key={section.key}>
                {section.groupStart && i > 0 ? (
                  <div className="mx-3 my-3 border-t border-sidebar-border" aria-hidden />
                ) : null}
                <SidebarLink
                  href={section.href}
                  label={section.label}
                  icon={SECTION_ICONS[section.key] ?? Package}
                  active={activeKey === section.key}
                  collapsed={collapsed}
                />
              </li>
            ))}
          </ul>
        </nav>

        {/* POS Terminal Quick Access — hidden without an active subscription */}
        {!locked ? (
          <div className="border-t border-sidebar-border p-2">
            <SidebarTerminalLink collapsed={collapsed} />
          </div>
        ) : null}
      </aside>
    </TooltipProvider>
  );
}

function SidebarLink({
  href,
  label,
  icon: Icon,
  active,
  collapsed,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  collapsed: boolean;
}) {
  const link = (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors duration-100",
        collapsed && "justify-center gap-0",
        active
          ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      )}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className={cn("whitespace-nowrap", collapsed && "hidden")}>{label}</span>
    </Link>
  );

  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

// ─── Bottom "Open POS Terminal" quick-link ──────────────────────────────────

function SidebarTerminalLink({ collapsed }: { collapsed: boolean }) {
  const body = (
    <Link
      href="/terminal"
      className={cn(
        "flex items-center gap-3 rounded-md bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground",
        "hover:bg-primary-strong",
        collapsed && "justify-center gap-0 px-3"
      )}
    >
      <Monitor className="h-5 w-5 shrink-0" />
      <span className={cn("whitespace-nowrap", collapsed && "hidden")}>
        Open POS
      </span>
    </Link>
  );

  if (!collapsed) return body;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{body}</TooltipTrigger>
      <TooltipContent side="right">Open POS</TooltipContent>
    </Tooltip>
  );
}
