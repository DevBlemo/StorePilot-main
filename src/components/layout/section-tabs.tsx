"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNavSections } from "@/hooks/use-nav-sections";
import { sectionKeyForPath } from "@/lib/nav/sections";

/**
 * The current section's pages as a tab strip, replacing the sidebar's old
 * dropdowns. Shown on a section's list pages only: detail and form pages
 * (an order, a new invoice) have their own back link and don't need it.
 * Everyday pages are tabs; the rest sit under "More".
 */
export function SectionTabs() {
  const pathname = usePathname();
  const sections = useNavSections();
  const key = sectionKeyForPath(pathname);
  const section = sections.find((s) => s.key === key);

  if (!section || section.tabs.length < 2) return null;
  if (!section.tabs.some((t) => t.href === pathname)) return null;

  const primary = section.tabs.filter((t) => t.primary);
  const more = section.tabs.filter((t) => !t.primary);
  const activeMore = more.find((t) => t.href === pathname);

  return (
    <nav
      aria-label={section.label}
      className="-mx-4 -mt-4 mb-6 border-b border-border px-4 md:-mx-6 md:-mt-6 md:px-6 lg:-mx-8 lg:-mt-8 lg:px-8"
    >
      <ul className="-mb-px flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {primary.map((tab) => (
          <li key={tab.href} className="shrink-0">
            <TabLink href={tab.href} active={tab.href === pathname}>
              {tab.label}
            </TabLink>
          </li>
        ))}
        {more.length > 0 ? (
          <li className="shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  tabClass(!!activeMore),
                  "inline-flex items-center gap-1 outline-none"
                )}
              >
                {activeMore ? activeMore.label : "More"}
                <ChevronDown className="h-3.5 w-3.5" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-48">
                {more.map((tab) => (
                  <DropdownMenuItem key={tab.href} asChild>
                    <Link
                      href={tab.href}
                      aria-current={tab.href === pathname ? "page" : undefined}
                      className={cn(tab.href === pathname && "font-semibold")}
                    >
                      {tab.label}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}

function tabClass(active: boolean) {
  return cn(
    "block whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors duration-100",
    "focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring",
    active
      ? "border-primary text-foreground"
      : "border-transparent text-muted-foreground hover:text-foreground"
  );
}

function TabLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={tabClass(active)}>
      {children}
    </Link>
  );
}
