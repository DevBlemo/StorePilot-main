"use client";

import * as React from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/**
 * Marketing mobile menu — Studio Modular-inspired circular clip-path reveal
 * with a spring content animation. Zero animation libraries — every effect
 * runs from a single `sp-overlay-open` class toggled on <html>. The CSS
 * choreography lives in `globals.css` under the `/* Marketing mobile menu` * /
 * comment block.
 *
 * Design decisions carried over from the reference (studiomodular.be):
 *   * Overlay is a full-screen fixed panel with three nested clip/scale
 *     layers, each transitioning on a staggered `transition-delay` — the
 *     outer clip fires immediately, second layer at +250ms, content at
 *     +300ms with a bouncy `linear()` curve.
 *   * Trigger is a labeled pill button — not a hamburger icon. Text
 *     swaps between "Menu" and "Close". While the overlay is open the
 *     trigger is hidden and the overlay's own X owns closing: this panel
 *     renders inside the nav header, whose stacking context buries the
 *     trigger underneath it. See `.sp-overlay__close` in globals.css.
 *   * `inert` attribute on the overlay when closed removes it from tab
 *     order + AX tree without fighting the CSS transition.
 *   * Escape closes; blur on the last focusable element returns focus to
 *     the trigger — a minimal focus trap without a library.
 *   * All transitions are inside `@media (prefers-reduced-motion:
 *     no-preference)`; users who opt out see instant open/close.
 */

const OPEN_CLASS = "sp-overlay-open";
const LABEL_CLOSED = "Menu";
const LABEL_OPEN = "Close";
const ARIA_CLOSED = "Open menu";
const ARIA_OPEN = "Close menu";
const OVERLAY_ID = "sp-mobile-overlay";

export interface MobileMenuItem {
  label: string;
  href: string;
  description?: string;
}

interface Props {
  items: MobileMenuItem[];
}

export function MobileMenuOverlay({ items }: Props) {
  const [open, setOpen] = React.useState(false);
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const lastFocusableRef = React.useRef<HTMLAnchorElement>(null);
  // Separates "just closed" from "never opened", so the first render can't
  // pull focus onto the trigger.
  const wasOpenRef = React.useRef(false);

  // Sync body class + inert attribute with open state. Runs on every open
  // change; on unmount / route change we scrub the class so navigating
  // between marketing pages can't leave the body scroll-locked.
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

  // Focus follows the panel: into the X on open, back to the trigger on
  // close. Declared after the effect above so the `sp-overlay-open` class
  // is already off by the time we focus the trigger — it is
  // `visibility: hidden` while open and would refuse focus.
  React.useEffect(() => {
    if (open) {
      closeRef.current?.focus();
    } else if (wasOpenRef.current) {
      triggerRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open]);

  // Escape + focus-wrap listeners. Only mounted while open — nothing to
  // clean up when closed.
  React.useEffect(() => {
    if (!open) return;

    const onKeydown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    // Wraps to the X, not the trigger: the trigger is hidden while open.
    const onLastBlur = () => {
      if (open) closeRef.current?.focus();
    };

    document.addEventListener("keydown", onKeydown);
    const lastLink = lastFocusableRef.current;
    lastLink?.addEventListener("blur", onLastBlur);

    return () => {
      document.removeEventListener("keydown", onKeydown);
      lastLink?.removeEventListener("blur", onLastBlur);
    };
  }, [open]);

  const closeAndNavigate = () => setOpen(false);

  return (
    <>
      {/* Pill trigger — mirrors Studio Modular's "Menu / Sluiten" pattern.
          Sits inside the site header on mobile only. */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-controls={OVERLAY_ID}
        aria-expanded={open}
        aria-label={open ? ARIA_OPEN : ARIA_CLOSED}
        className={cn(
          "sp-overlay-trigger",
          "inline-flex h-10 items-center justify-center rounded-full px-5 text-sm font-semibold",
          "bg-foreground text-background",
          "transition-colors duration-200 ease-in",
          // Swaps with the inline nav at lg, not md: five links plus two
          // actions have no room inside the pill on a tablet.
          "lg:hidden"
        )}
      >
        {open ? LABEL_OPEN : LABEL_CLOSED}
      </button>

      {/* Overlay — fixed inset-0, three nested layers. Rendered at all
          times (never conditionally); its visibility is controlled purely
          by CSS transitions from the .sp-overlay-open class on <html>. */}
      <div
        ref={overlayRef}
        id={OVERLAY_ID}
        className="sp-overlay lg:hidden"
        inert={!open}
      >
        <div className="sp-overlay__outer">
          <div className="sp-overlay__inner">
            <button
              ref={closeRef}
              type="button"
              onClick={() => setOpen(false)}
              aria-label={ARIA_OPEN}
              className="sp-overlay__close"
            >
              <X aria-hidden className="h-6 w-6" />
            </button>

            <div className="sp-overlay__content">
              <nav
                aria-label="Mobile primary"
                className="flex w-full flex-col items-center gap-4"
              >
                {items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={closeAndNavigate}
                    className={cn(
                      "sp-overlay-link",
                      "font-semibold leading-none tracking-tight",
                      "text-background hover:text-background/70",
                      "transition-colors duration-150"
                    )}
                  >
                    {item.label}
                  </Link>
                ))}
              </nav>

              <div className="mt-10 flex w-full max-w-xs flex-col gap-3">
                <Button asChild size="lg" className="w-full">
                  <Link href="/register" onClick={closeAndNavigate}>
                    Start free
                  </Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="lg"
                  className="w-full border-background/40 bg-transparent text-background hover:bg-background/10 hover:text-background"
                >
                  <Link
                    ref={lastFocusableRef}
                    href="/login"
                    onClick={closeAndNavigate}
                  >
                    Sign in
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
