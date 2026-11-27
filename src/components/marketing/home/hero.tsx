"use client";

import * as React from "react";
import Image from "next/image";
import { RotatingWord } from "@/components/marketing/rotating-word";

/* Nouns cycled through the lede. Each has to read naturally in the slot
   "We run your ___ end to end", so they stay singular or collective. */
const CAPABILITIES = [
  "Checkout",
  "Inventory",
  "Branches",
  "Reports",
  "Payments",
  "Receipts",
  "Suppliers",
  "Team",
] as const;

/* Motion constants. The field pulls away from the window edges and rounds off
   its bottom corners over the first INSET_SCROLL pixels, while the device
   parallaxes down and tilts away from the reader. */
const INSET_SCROLL = 150; // px of scroll the edge treatment plays over
const INSET_MAX = 10; // px the field insets from each side
const RADIUS_MAX = 42; // px of bottom-corner rounding
const PARALLAX = 0.28; // px of lift per px scrolled
const PARALLAX_MOBILE = 0.1;
const TILT_RATE = 0.018; // deg per px scrolled
const TILT_MAX = 7; // deg
const PERSPECTIVE = 1100; // px
const ENTRANCE_MS = 800;
const ENTRANCE_DELAY_MS = 150;

/* Must stay in step with the 769px breakpoints in globals.css: the tilt origin
   is set in CSS but the tilt itself is computed here, and they have to agree
   about which layout they are animating. */
const MOBILE_MAX = 768;

/* useLayoutEffect would warn during the server pass; the entrance has to land
   before first paint or the device visibly jumps down before rising. */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export function Hero() {
  const sectionRef = React.useRef<HTMLElement>(null);
  const stageRef = React.useRef<HTMLDivElement>(null);
  // True only while the entrance owns the stage transform, so the scroll
  // handler cannot fight it for the same property mid-flight.
  const enteringRef = React.useRef(false);

  useIsomorphicLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Park the device on the bottom edge of the window, then let it rise into
    // place. The offset is left as a CSS max() so it reads live viewport
    // units: on a window shorter than the hero there is no gap to travel and
    // it pins to 0, which is why short laptops get no slide at all.
    const stageBottom = Math.round(
      stage.getBoundingClientRect().bottom + window.scrollY
    );
    enteringRef.current = true;
    stage.style.transition = "none";
    stage.style.transform = `translateY(max(0px, calc(100dvh - ${stageBottom}px)))`;

    const start = window.setTimeout(() => {
      stage.style.transition = `transform ${ENTRANCE_MS}ms cubic-bezier(0, 0, 0.2, 1)`;
      stage.style.transform = "translateY(0)";
    }, ENTRANCE_DELAY_MS);

    const settle = window.setTimeout(() => {
      enteringRef.current = false;
      stage.style.transition = "";
      // Hand the transform back to the scroll handler at the current offset,
      // otherwise the device sits at rest until the next scroll event.
      window.dispatchEvent(new Event("scroll"));
    }, ENTRANCE_DELAY_MS + ENTRANCE_MS);

    return () => {
      window.clearTimeout(start);
      window.clearTimeout(settle);
    };
  }, []);

  React.useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let lastEdge = -1;
    let lastTransform = "";

    const apply = () => {
      frame = 0;
      const y = window.scrollY;

      const edge = Math.min(1, y / INSET_SCROLL);
      if (edge !== lastEdge) {
        lastEdge = edge;
        section.style.setProperty("--sp-hero-inset", `${edge * INSET_MAX}px`);
        section.style.setProperty("--sp-hero-radius", `${edge * RADIUS_MAX}px`);
      }

      if (enteringRef.current || reduced.matches) return;

      const mobile = window.innerWidth <= MOBILE_MAX;
      const lift = y * (mobile ? PARALLAX_MOBILE : PARALLAX);
      const tilt = mobile ? 0 : Math.min(TILT_MAX, y * TILT_RATE);
      const transform = `perspective(${PERSPECTIVE}px) rotateX(${tilt.toFixed(
        3
      )}deg) translateY(${lift.toFixed(2)}px)`;

      if (transform !== lastTransform) {
        lastTransform = transform;
        stage.style.transform = transform;
      }
    };

    // Coalesce to one write per frame; both listeners can fire in bursts.
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(apply);
    };

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    schedule();

    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      // Tells the site nav it has a field to sit in: the bar starts flush
      // and transparent here, and only gathers into its pill once this
      // section has been scrolled past. See globals.css, `Marketing site
      // navigation`.
      data-sp-hero
      className="sp-hero bg-primary text-primary-foreground"
    >
      <div className="sp-hero__copy">
        <h1 className="sp-hero__title font-display">
          Stop guessing,
          <br />
          Start selling.
        </h1>

        <p className="sp-hero__lede">
          We run your <RotatingWord words={CAPABILITIES} />
          <span className="sr-only">shop</span> end to end, on one flat monthly
          price.
        </p>
      </div>

      <div ref={stageRef} className="sp-hero__stage">
        <Image
          src="/images/pos-device-cutout.png"
          alt="StorePilot open on a handheld POS terminal, showing weekly revenue and top-branch figures."
          width={1015}
          height={1282}
          priority
          sizes="(max-width: 768px) 86vw, 505px"
        />
      </div>
    </section>
  );
}
