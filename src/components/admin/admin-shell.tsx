"use client";

import * as React from "react";
import Link from "next/link";
import { Menu, ShieldCheck, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminNav } from "@/components/admin/admin-nav";
import { MobileAdminSidebarOverlay } from "@/components/admin/mobile-admin-sidebar-overlay";
import { SupportSessionBanner } from "@/components/admin/support-session-banner";
import { ThemeSwitcher } from "@/components/ui/theme-switcher";
import { adminSignOutAction } from "@/app/(admin-auth)/ops-66qt1zcntlbizv/login/actions";
import type { PlatformAdminRole, SupportSession } from "@/types/database";

/**
 * Responsive shell for the platform-admin surface.
 *
 * Layout behaviour:
 *   * Mobile (< lg 1024px): mobile top bar with hamburger trigger; sidebar
 *     lives inside a fullscreen clip-reveal overlay (see
 *     MobileAdminSidebarOverlay). Content spans the full width.
 *   * Desktop (>= lg): fixed 240px inline sidebar on the left; content
 *     fills the remaining width. Content is padding-scaled by breakpoint.
 */

interface Props {
  admin: {
    email: string | null;
    role: PlatformAdminRole;
  };
  supportSession: SupportSession | null;
  supportTargetName: string | null;
  children: React.ReactNode;
}

export function AdminShell({
  admin,
  supportSession,
  supportTargetName,
  unreadCount = 0,
  children,
}: Props & { unreadCount?: number }) {
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-card/50 lg:flex">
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
                title={admin.email ?? undefined}
              >
                {admin.email ?? "Unknown"}
              </div>
              <div className="text-muted-foreground">Your tier</div>
            </div>
            <RoleBadge role={admin.role} />
          </div>
          <ThemeSwitcher compact className="mb-2" />
          <div className="flex items-center justify-between gap-2">
            <Link
              href="/overview"
              className="text-muted-foreground underline-offset-2 hover:underline"
            >
              ← Back to dashboard
            </Link>
            <form action={adminSignOutAction}>
              <button
                type="submit"
                className="flex items-center gap-1 text-destructive underline-offset-2 hover:underline"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>

      {/* Mobile sidebar overlay */}
      <MobileAdminSidebarOverlay unreadCount={unreadCount}
        open={mobileOpen}
        onOpenChange={setMobileOpen}
        adminEmail={admin.email ?? "Unknown"}
        adminRole={admin.role}
      />

      {/* Main area */}
      {/* min-w-0 is load-bearing: a flex child defaults to min-width:auto, so
          without it any wide table inside forces this column past the viewport
          and the whole page scrolls sideways. With it, the shell holds its
          width and each table scrolls inside its own overflow-x-auto box. */}
      <main className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
        {/* Mobile header bar */}
        <div className="flex h-14 items-center justify-between border-b border-border bg-card/50 px-4 lg:hidden">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Open menu"
            onClick={() => setMobileOpen(true)}
            className="h-9 w-9"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold">Platform Admin</span>
          </div>
          <RoleBadge role={admin.role} />
        </div>

        {supportSession && (
          <SupportSessionBanner
            session={supportSession}
            orgName={supportTargetName ?? "Unknown organisation"}
          />
        )}
        <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6 sm:py-6">
          {children}
        </div>
      </main>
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
