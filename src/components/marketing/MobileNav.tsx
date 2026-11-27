"use client";

import * as React from "react";
import Link from "next/link";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Variants,
} from "framer-motion";

/**
 * Mobile-only full-screen takeover navigation.
 *
 * A minimal fixed top bar with a text toggle; opening it mounts a
 * full-viewport panel whose links reveal on a stagger and leave
 * bottom-to-top. Everything here is hidden from `md` up — the desktop nav is
 * a separate component and this file must never affect it.
 *
 * Theming: every colour is read through a `--mnav-*` custom property with a
 * design-token fallback, so setting e.g. `--mnav-bg` on any ancestor
 * re-themes the takeover without touching this file.
 */

/* Numbers are derived from position (00, 01, …), so reordering this list
   renumbers the menu on its own. */
const NAV_ITEMS: { label: string; href: string }[] = [
  { label: "Home", href: "/" },
  { label: "The Idea", href: "/the-idea" },
  { label: "The Stories", href: "/the-stories" },
  { label: "Wine", href: "/wine" },
  { label: "Drink It", href: "/drink-it" },
  { label: "Contacts", href: "/contacts" },
];

/* Placeholders — swap for the real details. */
const CONTACT = {
  address: ["Via Bolgherese 1", "57022 Castagneto Carducci (LI)"],
  phone: { label: "+39 000 000 0000", href: "tel:+390000000000" },
  email: "hello@example.com",
};

const LANGUAGES = ["IT", "EN"] as const;
type Language = (typeof LANGUAGES)[number];

const PANEL_ID = "mobile-nav-panel";

/* Typed as a tuple, not number[], so it satisfies Motion's cubic-bezier
   signature rather than widening to a keyframe array. */
const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/* ── Variants ──
   Two sets. The motion set is the real choreography; the reduced set keeps
   the same variant *names* so the component can swap between them without
   any conditional JSX — see the prefers-reduced-motion note below. */

export const panelVariants: Variants = {
  hidden: { opacity: 0, scale: 0.98 },
  visible: { opacity: 1, scale: 1, transition: { duration: 0.4, ease: EASE } },
  // Held back so the links have cleared before the ground goes with them.
  exit: {
    opacity: 0,
    scale: 0.98,
    transition: { duration: 0.3, ease: EASE, delay: 0.16 },
  },
};

export const listVariants: Variants = {
  hidden: {},
  // delayChildren buys the panel time to arrive before the first link moves.
  visible: { transition: { staggerChildren: 0.06, delayChildren: 0.12 } },
  // staggerDirection: -1 walks the list backwards, so links leave bottom-to-top.
  exit: { transition: { staggerChildren: 0.04, staggerDirection: -1 } },
};

export const itemVariants: Variants = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } },
  exit: { opacity: 0, y: 24, transition: { duration: 0.25, ease: EASE } },
};

/* Reduced-motion counterparts: no transforms, no stagger, no duration. The
   panel still mounts and unmounts, it just does so instantly. */
export const panelVariantsReduced: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0 } },
  exit: { opacity: 0, transition: { duration: 0 } },
};

export const listVariantsReduced: Variants = {
  hidden: {},
  visible: {},
  exit: {},
};

export const itemVariantsReduced: Variants = {
  hidden: { opacity: 1 },
  visible: { opacity: 1 },
  exit: { opacity: 1 },
};

export function MobileNav() {
  const [isOpen, setIsOpen] = React.useState(false);
  const [language, setLanguage] = React.useState<Language>("IT");

  const toggleRef = React.useRef<HTMLButtonElement>(null);
  const firstLinkRef = React.useRef<HTMLAnchorElement>(null);
  // Distinguishes "closed just now" from "has never been open", so the first
  // render can't yank focus onto the toggle.
  const wasOpenRef = React.useRef(false);

  // `useReducedMotion` is null until it has a window to ask, so compare
  // explicitly rather than leaning on truthiness.
  const prefersReduced = useReducedMotion() === true;

  const panel = prefersReduced ? panelVariantsReduced : panelVariants;
  const list = prefersReduced ? listVariantsReduced : listVariants;
  const item = prefersReduced ? itemVariantsReduced : itemVariants;

  const close = React.useCallback(() => setIsOpen(false), []);

  /* Scroll lock. The cleanup runs on close *and* on unmount, which is the
     whole point: if this component is removed while the overlay is open —
     a route change that swaps the layout, a hot reload — the page must not
     be left frozen. The previous inline value is restored rather than
     cleared, so we don't stomp a lock some other component owns. */
  React.useEffect(() => {
    if (!isOpen) return;
    const { body } = document;
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  /* Escape closes. Only bound while open, so there is no idle listener. */
  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, close]);

  /* Focus moves into the panel on open and back to the toggle on close.
     AnimatePresence mounts the panel in the same commit that flips isOpen,
     so the link is already in the DOM by the time this effect runs — the
     entrance animation plays around a focused element, which is fine. */
  React.useEffect(() => {
    if (isOpen) {
      firstLinkRef.current?.focus();
    } else if (wasOpenRef.current) {
      toggleRef.current?.focus();
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  return (
    <>
      {/* Top bar — above the panel, so the toggle stays reachable while the
          takeover is open and can double as the Close control. */}
      <div className="fixed inset-x-0 top-0 z-50 flex h-14 items-center justify-between px-5 md:hidden">
        <Link
          href="/"
          onClick={close}
          className={
            isOpen
              ? "text-[var(--mnav-ink,var(--background))] text-sm font-semibold uppercase tracking-[0.18em] transition-colors"
              : "text-[var(--mnav-bar-ink,var(--foreground))] text-sm font-semibold uppercase tracking-[0.18em] transition-colors"
          }
        >
          Imperiale
        </Link>

        <button
          ref={toggleRef}
          type="button"
          onClick={() => setIsOpen((open) => !open)}
          aria-expanded={isOpen}
          aria-controls={PANEL_ID}
          className={
            isOpen
              ? "text-[var(--mnav-ink,var(--background))] -mr-1 p-1 text-sm font-medium uppercase tracking-[0.14em] transition-colors"
              : "text-[var(--mnav-bar-ink,var(--foreground))] -mr-1 p-1 text-sm font-medium uppercase tracking-[0.14em] transition-colors"
          }
        >
          {isOpen ? "Close" : "Menu"}
        </button>
      </div>

      <AnimatePresence>
        {isOpen ? (
          /* A labelled <nav>, not a dialog: there is no focus trap here by
             design, and claiming aria-modal would hide the Close button —
             which lives in the bar, outside this element — from assistive
             tech. 100dvh, so mobile browser chrome collapsing doesn't leave
             a strip of page showing at the bottom. */
          <motion.nav
            id={PANEL_ID}
            aria-label="Mobile primary"
            variants={panel}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed inset-x-0 top-0 z-40 h-dvh overflow-y-auto bg-[var(--mnav-bg,var(--foreground))] text-[var(--mnav-ink,var(--background))] md:hidden"
          >
            <div className="flex min-h-dvh flex-col justify-between px-5 pb-10 pt-24">
              <motion.ul variants={list} className="flex flex-col">
                {NAV_ITEMS.map((navItem, index) => (
                  <motion.li key={navItem.href} variants={item}>
                    <Link
                      ref={index === 0 ? firstLinkRef : undefined}
                      href={navItem.href}
                      onClick={close}
                      className="flex items-baseline gap-4 py-2 text-[clamp(2rem,10vw,3.25rem)] font-medium leading-[1.15] tracking-tight"
                    >
                      {/* Decorative — the position is already conveyed by the
                          list, so don't make a screen reader read it out. */}
                      <span
                        aria-hidden="true"
                        className="text-[var(--mnav-muted,color-mix(in_oklab,var(--background)_45%,transparent))] text-xs font-normal tabular-nums tracking-[0.14em]"
                      >
                        {String(index).padStart(2, "0")}
                      </span>
                      {navItem.label}
                    </Link>
                  </motion.li>
                ))}
              </motion.ul>

              {/* Secondary block — rides the same stagger as the links, so it
                  lands last on the way in and leaves first on the way out. */}
              <motion.div
                variants={list}
                className="mt-16 flex flex-col gap-6 border-t border-[var(--mnav-rule,color-mix(in_oklab,var(--background)_14%,transparent))] pt-8 text-sm leading-relaxed"
              >
                <motion.div variants={item} className="flex items-center gap-3">
                  {LANGUAGES.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setLanguage(code)}
                      aria-pressed={language === code}
                      className={
                        language === code
                          ? "text-[var(--mnav-ink,var(--background))] text-sm font-medium uppercase tracking-[0.14em]"
                          : "text-[var(--mnav-muted,color-mix(in_oklab,var(--background)_45%,transparent))] text-sm font-medium uppercase tracking-[0.14em]"
                      }
                    >
                      {code}
                    </button>
                  ))}
                </motion.div>

                <motion.address
                  variants={item}
                  className="not-italic text-[var(--mnav-muted,color-mix(in_oklab,var(--background)_45%,transparent))]"
                >
                  {CONTACT.address.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </motion.address>

                <motion.div variants={item} className="flex flex-col gap-1">
                  <a href={CONTACT.phone.href} onClick={close}>
                    {CONTACT.phone.label}
                  </a>
                  <a href={`mailto:${CONTACT.email}`} onClick={close}>
                    {CONTACT.email}
                  </a>
                </motion.div>
              </motion.div>
            </div>
          </motion.nav>
        ) : null}
      </AnimatePresence>
    </>
  );
}
