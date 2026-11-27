"use client";

import * as React from "react";
import { cn } from "@/lib/utils/cn";

/**
 * A statement that resolves word by word as the reader scrolls.
 *
 * The section is a tall track holding a viewport-height pinned panel, so the
 * text sits still while the scroll it absorbs drives a single 0→1 progress
 * value. Each word owns a slice of that value and crosses from `--muted` to
 * `--foreground` across it.
 *
 * Colours are written straight onto the spans from a rAF rather than held in
 * state: a scroll-linked React re-render would rebuild every word on every
 * frame, and there can be a few dozen of them.
 */

/* Word i begins lighting at 0.85·i/N rather than i/N, and its ramp is one
   slice plus a little overlap. Together they mean neighbouring words are
   always mid-transition together — the reveal reads as a wave rather than a
   row of switches — and the last word finishes around 90% of the track
   instead of exactly at the end, so the statement is never still resolving
   as the panel unpins. */
const START_COMPRESSION = 0.85;
const RAMP_OVERLAP = 0.04;

export function ScrollRevealStatement({
  text,
  className,
}: {
  /** Plain sentence; split on whitespace, one span per word. */
  text: string;
  className?: string;
}) {
  const words = React.useMemo(() => text.trim().split(/\s+/), [text]);
  const trackRef = React.useRef<HTMLElement>(null);
  const wordRefs = React.useRef<(HTMLSpanElement | null)[]>([]);

  React.useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    // Reduced motion gets the statement outright — the CSS drops the pinned
    // track with it, so there is no tall stretch of scroll left doing nothing.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const count = words.length;
    const ramp = 1 / count + RAMP_OVERLAP;
    const lastPct = new Array<number>(count).fill(-1);
    let frame = 0;

    const apply = () => {
      frame = 0;
      // Travel available once the panel is pinned: track height less the one
      // viewport the panel itself occupies.
      const travel = track.offsetHeight - window.innerHeight;
      if (travel <= 0) return;
      const progress = Math.min(
        1,
        Math.max(0, -track.getBoundingClientRect().top / travel)
      );

      for (let i = 0; i < count; i += 1) {
        const word = wordRefs.current[i];
        if (!word) continue;

        const eased =
          (progress - (i / count) * START_COMPRESSION) / ramp;
        const pct = Math.round(Math.min(1, Math.max(0, eased)) * 100);

        // Whole percents only, and only on change: it keeps the writes sparse
        // while the CSS colour transition smooths the steps between them.
        if (pct === lastPct[i]) continue;
        lastPct[i] = pct;
        word.style.color =
          pct >= 100
            ? "var(--foreground)"
            : pct <= 0
              ? "var(--muted)"
              : `color-mix(in srgb, var(--foreground) ${pct}%, var(--muted))`;
      }
    };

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
  }, [words]);

  return (
    <section ref={trackRef} className="sp-reveal">
      <div className="sp-reveal__pin">
        <div className="sp-reveal__inner">
          <p className={cn("sp-reveal__copy font-display", className)}>
            {words.map((word, i) => (
              <span
                key={`${i}-${word}`}
                className="sp-reveal__word"
                ref={(node) => {
                  wordRefs.current[i] = node;
                }}
              >
                {word}{" "}
              </span>
            ))}
          </p>
        </div>
      </div>
    </section>
  );
}
