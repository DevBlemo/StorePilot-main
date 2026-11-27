"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/marketing/primitives";
import { MobileMenuOverlay } from "@/components/marketing/mobile-menu-overlay";

/**
 * Marketing site navigation.
 *
 * A single bar with two states: flush against a hero, or gathered into a
 * floating pill. All of the styling — both states and the morph between
 * them — lives in `globals.css` under the `Marketing site navigation`
 * block. This file only decides *when* the bar is settled, and writes that
 * as one attribute.
 *
 * Which state a page starts in is a CSS question, not a JS one: the
 * stylesheet keys the flush state off `:root:has([data-sp-hero])`, so a
 * page with a hero paints flush and a page without paints the pill, both on
 * the first frame. Any page can opt in by putting `data-sp-hero` on its
 * opening section — nothing here needs to know the route.
 */

const navItems: { label: string; href: string; description?: string }[] = [
  { label: "Product", href: "/#product", description: "Modules, capabilities, and live demo" },
  { label: "Features", href: "/features", description: "Every capability, organized by job" },
  { label: "Industries", href: "/industries", description: "Retail, pharmacy, restaurant & more" },
  { label: "Pricing", href: "/pricing", description: "Plans, comparisons, FAQ" },
  { label: "Resources", href: "/resources", description: "Guides, docs, and customer stories" },
];

/* Hysteresis. Settling costs more scroll than un-settling, so a trackpad
   hovering around the threshold can't strobe the bar between states. */
const SETTLE_AT = 24; // px scrolled before the pill forms
const RELEASE_AT = 8; // px it has to come back under to dissolve again

/* The state has to be correct before the first paint of the hydrated tree,
   or a page restored mid-scroll shows the flush bar over its content for a
   frame. useLayoutEffect would warn during the server pass. */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/** `/features` matches `/features` and `/features/x`; `/#product` matches `/`. */
function isActive(href: string, pathname: string) {
  const path = href.split("#")[0] || "/";
  if (path === "/") return pathname === "/";
  return pathname === path || pathname.startsWith(`${path}/`);
}

export function SiteHeader() {
  const pathname = usePathname();
  const navRef = React.useRef<HTMLElement>(null);

  useIsomorphicLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    let frame = 0;
    // Read back rather than tracking in React state: the attribute is the
    // only copy of this, and nothing about it needs a re-render.
    let settled = nav.hasAttribute("data-scrolled");

    const apply = () => {
      frame = 0;
      const next = settled
        ? window.scrollY > RELEASE_AT
        : window.scrollY > SETTLE_AT;
      if (next === settled) return;
      settled = next;
      nav.toggleAttribute("data-scrolled", next);
    };

    // Scroll fires far faster than the screen refreshes; one read per frame
    // is all the bar can act on.
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(apply);
    };

    window.addEventListener("scroll", schedule, { passive: true });

    // Sync and arm the transitions in the same task, so this first
    // correction lands as a starting position rather than an animation.
    apply();
    nav.setAttribute("data-ready", "");

    return () => {
      window.removeEventListener("scroll", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
    // Re-syncs after a route change, when the page under the bar — and the
    // scroll position with it — has been swapped out.
  }, [pathname]);

  return (
    <header ref={navRef} className="sp-nav">
      <div className="sp-nav__bar">
        <div className="sp-nav__zone sp-nav__zone--start">
          <Link href="/" aria-label="StorePilot home" className="sp-nav__brand">
            <Wordmark />
          </Link>
        </div>

        <nav
          className="hidden lg:flex sp-nav__links"
          aria-label="Primary"
        >
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="sp-nav__link"
              aria-current={isActive(item.href, pathname) ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="sp-nav__zone sp-nav__zone--end">
          <Link href="/login" className="hidden lg:inline-flex sp-nav__signin">
            Sign in
          </Link>
          <Link href="/register" className="hidden lg:inline-flex sp-nav__cta">
            Start free
          </Link>

          {/* Mobile + tablet menu — Studio Modular-inspired fullscreen overlay
              with circular clip-path reveal + spring content. See
              components/marketing/mobile-menu-overlay.tsx. */}
          <MobileMenuOverlay items={navItems} />
        </div>
      </div>
    </header>
  );
}
