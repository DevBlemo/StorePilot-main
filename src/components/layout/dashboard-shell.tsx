"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePermissions } from "@/hooks/use-permissions";
import { useAuthStore } from "@/stores/auth-store";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { ViewAsBanner } from "@/components/layout/view-as-banner";
import { SectionTabs } from "@/components/layout/section-tabs";
import { MobileSidebarOverlay } from "@/components/layout/mobile-sidebar-overlay";
import { GraceBanner } from "@/components/billing/grace-banner";

/**
 * Client shell for the dashboard layout.
 * Owns the collapsed/mobile-open state of the sidebar.
 * The server component layout passes children + session context to AuthProvider,
 * which wraps this shell.
 *
 * Mobile navigation uses a full-screen overlay (see MobileSidebarOverlay,
 * instant open/close — no animation). Desktop uses the standard inline
 * sidebar with a collapse toggle.
 */
export function DashboardShell({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  useRevokedAccessExit();

  return (
    <div className="sp-app flex h-dvh overflow-hidden bg-background">
      {/* Desktop Sidebar */}
      <div className="hidden lg:block">
        <Sidebar collapsed={sidebarCollapsed} />
      </div>

      {/* Mobile Sidebar — fullscreen clip-reveal overlay */}
      <MobileSidebarOverlay
        open={mobileSidebarOpen}
        onOpenChange={setMobileSidebarOpen}
      />

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Header
          onToggleSidebar={() => setSidebarCollapsed(!sidebarCollapsed)}
          onToggleMobileSidebar={() => setMobileSidebarOpen(true)}
          sidebarCollapsed={sidebarCollapsed}
        />
        <ViewAsBanner />
        <GraceBanner />
        {/* overflow-x-clip: one over-wide element must never slide the whole
            page sideways on a phone; wide tables scroll inside their own box. */}
        <main className="min-w-0 flex-1 overflow-y-auto overflow-x-clip bg-background p-4 md:p-6 lg:p-8">
          <SectionTabs />
          {children}
        </main>
      </div>
    </div>
  );
}

/**
 * Someone in the back office only through an owner's individual grant (a
 * cashier given Expenses) whose grant was just revoked: back to the till,
 * without waiting for them to reload. The server already refuses their next
 * request; this just stops them looking at a page they can no longer use.
 */
function useRevokedAccessExit() {
  const router = useRouter();
  const { isLoading, hasBackOffice } = usePermissions();
  // An owner previewing a role with "View as" stays put.
  const previewing = useAuthStore((s) => !!s.impersonatedRole);
  useEffect(() => {
    if (!isLoading && !previewing && !hasBackOffice) router.replace("/terminal");
  }, [isLoading, previewing, hasBackOffice, router]);
}
