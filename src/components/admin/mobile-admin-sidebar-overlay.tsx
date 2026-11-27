"use client";

import * as React from "react";
import Link from "next/link";
import { X, ShieldCheck, LogOut } from "lucide-react";
import { ThemeSwitcher } from "@/components/ui/theme-switcher";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminNav } from "@/components/admin/admin-nav";
import { adminSignOutAction } from "@/app/(admin-auth)/ops-66qt1zcntlbizv/login/actions";
import type { PlatformAdminRole } from "@/types/database";

/**
 * Mobile admin sidebar — Studio Modular-inspired clip-reveal.
 *
 * Reuses the shared `.sp-dash-overlay*` CSS block (defined in globals.css)
 * for the animation. The DOM inside mirrors the desktop sidebar so
 * navigation UX stays identical — just wrapped in the overlay layers and
 * augmented with a close (X) button.
 *
 * The overlay closes automatically on route change (nav-link click).
 */

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  adminEmail: string;
  adminRole: PlatformAdminRole;
}

const OPEN_CLASS = "sp-dash-overlay-open";

export function MobileAdminSidebarOverlay({
  open,
  onOpenChange,
  adminEmail,
  adminRole,
  unreadCount = 0,
}: Props & { unreadCount?: number }) {
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const prevPathname = React.useRef(pathname);

  React.useEffect(() => {
    const html = document.documentElement;
    const overlay = overlayRef.current;
    if (open) {
      html.classList.add(OPEN_CLASS);
      overlay?.removeAttribute("inert");
    } else {
      html.classList.remove(OPEN_CLASS);
      overlay?.setAttribute("inert", "");
    }
    return () => {
      html.classList.remove(OPEN_CLASS);
    };
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKeydown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", onKeydown);
    return () => document.removeEventListener("keydown", onKeydown);
  }, [open, onOpenChange]);

  React.useEffect(() => {
    if (prevPathname.current !== pathname && open) {
      onOpenChange(false);
    }
    prevPathname.current = pathname;
  }, [pathname, open, onOpenChange]);

  return (
    <div
      ref={overlayRef}
      className="sp-dash-overlay lg:hidden"
      inert={!open}
      aria-label="Platform admin navigation"
    >
      <div className="sp-dash-overlay__outer">
        <div className="sp-dash-overlay__inner">
          <div className="relative flex h-full w-full flex-col">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close menu"
              onClick={() => onOpenChange(false)}
              className="absolute right-3 top-3 z-10 h-9 w-9 rounded-full"
            >
              <X className="h-5 w-5" />
            </Button>

            <div className="flex h-16 items-center gap-2 border-b border-border px-4">
              <ShieldCheck className="h-5 w-5 text-primary" />
              <div className="leading-tight">
                <div className="text-sm font-semibold">Platform Admin</div>
                <div className="text-xs text-muted-foreground">Internal only</div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <AdminNav unreadCount={unreadCount} />
            </div>

            <div className="border-t border-border p-3 text-xs">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div
                    className="truncate text-foreground"
                    title={adminEmail}
                  >
                    {adminEmail}
                  </div>
                  <div className="text-muted-foreground">Your tier</div>
                </div>
                <RoleBadge role={adminRole} />
              </div>
              <ThemeSwitcher compact className="mb-2" />
              <div className="flex items-center justify-between gap-2">
                <Link
                  href="/overview"
                  className="py-2 text-muted-foreground underline-offset-2 hover:underline"
                >
                  ← Back to dashboard
                </Link>
                <form action={adminSignOutAction}>
                  <button
                    type="submit"
                    className="flex items-center gap-1 py-2 text-destructive underline-offset-2 hover:underline"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function RoleBadge({ role }: { role: PlatformAdminRole }) {
  switch (role) {
    case "superadmin":
      return (
        <Badge className="bg-primary text-primary-foreground hover:bg-primary">
          superadmin
        </Badge>
      );
    case "admin":
      return <Badge variant="secondary">admin</Badge>;
    case "support":
      return <Badge variant="outline">support</Badge>;
    case "viewer":
    default:
      return (
        <Badge variant="outline" className="text-muted-foreground">
          viewer
        </Badge>
      );
  }
}
