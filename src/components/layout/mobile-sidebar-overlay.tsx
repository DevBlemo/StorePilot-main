"use client";

import * as React from "react";
import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Sidebar } from "@/components/layout/sidebar";

/**
 * Dashboard mobile sidebar — full-screen overlay wrapping the existing
 * `<Sidebar>` component. Opens and closes instantly (no animation, by
 * request — see globals.css .sp-dash-overlay rules).
 *
 * The internal navigation UX matches desktop verbatim — same accordion
 * behaviour, same active-route highlighting, same POS terminal quick-link.
 *
 * The overlay closes automatically on route change (nav-link click) so the
 * user doesn't have to close it manually after navigating.
 */

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const OPEN_CLASS = "sp-dash-overlay-open";

export function MobileSidebarOverlay({ open, onOpenChange }: Props) {
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const prevPathname = React.useRef(pathname);

  // Sync body class + inert attribute with open state.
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

  // Escape closes.
  React.useEffect(() => {
    if (!open) return;
    const onKeydown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", onKeydown);
    return () => document.removeEventListener("keydown", onKeydown);
  }, [open, onOpenChange]);

  // Close on route change — matches the "click a link → menu goes away"
  // behaviour users expect from a mobile nav.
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
      aria-label="Mobile navigation"
    >
      <div className="sp-dash-overlay__outer">
        <div className="sp-dash-overlay__inner">
          <div className="relative flex h-full w-full">
            {/* Close button — floats over the sidebar at top-right of the
                overlay's inner content. Kept high on the stack so it's
                clickable even before the spring settles. */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close menu"
              onClick={() => onOpenChange(false)}
              className="absolute right-3 top-3 z-10 h-9 w-9 rounded-full text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <X className="h-5 w-5" />
            </Button>

            <Sidebar />
          </div>
        </div>
      </div>
    </div>
  );
}
