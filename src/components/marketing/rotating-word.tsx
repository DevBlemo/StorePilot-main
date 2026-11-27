"use client";

import * as React from "react";
import { cn } from "@/lib/utils/cn";

/**
 * A noun that cycles itself inside a running sentence: it fades out, is
 * replaced, and fades back in while the gap it leaves animates to the new
 * word's width so the tail of the sentence slides rather than jumps.
 *
 * Marked `aria-hidden` — a word that rewrites itself every second and a half
 * is noise to a screen reader, so callers pair it with a static equivalent:
 *
 *   We run your <RotatingWord words={…} /><span className="sr-only">shop</span> end to end.
 */
export function RotatingWord({
  words,
  className,
  holdMs = 1500,
  fadeMs = 250,
}: {
  words: readonly string[];
  className?: string;
  /** Time a word stays up before the swap begins. */
  holdMs?: number;
  /** Fade-out length; the swap happens on its far side. */
  fadeMs?: number;
}) {
  const [index, setIndex] = React.useState(0);
  const [visible, setVisible] = React.useState(true);
  const [width, setWidth] = React.useState<number>();
  const [cycling, setCycling] = React.useState(false);
  const wordRef = React.useRef<HTMLElement>(null);

  // Reduced motion parks the sentence on the first word. Swapping the noun on
  // a timer is itself the motion here, not decoration around it, so slowing
  // the transitions would not be enough — the cycle has to stop.
  React.useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setCycling(!query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  React.useEffect(() => {
    if (!cycling || words.length < 2) return;

    let swap: number | undefined;
    const tick = window.setInterval(() => {
      setVisible(false);
      swap = window.setTimeout(() => {
        setIndex((current) => (current + 1) % words.length);
        setVisible(true);
      }, fadeMs);
    }, holdMs);

    return () => {
      window.clearInterval(tick);
      if (swap !== undefined) window.clearTimeout(swap);
    };
  }, [cycling, words.length, holdMs, fadeMs]);

  // The wrapper has to track the word's real width, and that changes on more
  // than just a swap: a webfont landing after first paint and a fluid
  // font-size crossing a viewport both resize it, and a width measured before
  // either would sit stale — visibly shoving the rest of the sentence
  // off-centre. Watching the word itself catches all three. It can overflow
  // the wrapper freely, so writing the wrapper's width back cannot resize it
  // again and loop.
  React.useEffect(() => {
    const word = wordRef.current;
    if (!word) return;

    if (typeof ResizeObserver === "undefined") {
      setWidth(word.offsetWidth);
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.ceil(entry.contentRect.width));
    });
    observer.observe(word);
    return () => observer.disconnect();
  }, []);

  return (
    <span className="sp-rotator" style={{ width }} aria-hidden>
      <strong
        ref={wordRef}
        className={cn("sp-rotator__word", className)}
        data-visible={visible}
      >
        {words[index]}
      </strong>
    </span>
  );
}
