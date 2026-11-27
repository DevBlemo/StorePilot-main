"use client";

import * as React from "react";

export type HorizontalCard = {
  id: string;
  /** 20×20 glyph shown before the title. */
  icon: React.ReactNode;
  title: string;
  description: string;
  /** Fills the card's illustration panel; positioned absolutely inside it. */
  panel: React.ReactNode;
  tint?: "muted" | "brand";
};

/**
 * A rail of cards that travels sideways as the reader scrolls down.
 *
 * The section is a tall track holding a viewport-height pinned panel. The
 * scroll the track absorbs maps to a translateX on the rail, running from
 * "first card centred" to "last card centred", so the whole set is read by
 * scrolling vertically. Cards additionally lag behind the scroll velocity and
 * fade up in sequence the first time each enters view.
 *
 * The track's height is derived from the card count so every card transition
 * gets the same amount of scroll regardless of how many there are.
 */

/* Scroll each card transition consumes. The reference spends 4/5 of a 500vh
   track moving five cards — 80vh per transition — and the remaining fifth on a
   closing flourish we do not have. Deriving the height instead of hardcoding
   500vh keeps that pacing without leaving a viewport of dead scroll at the end. */
const VH_PER_TRANSITION = 80;

/* Velocity lag: each card trails the scroll by an increasing amount, which is
   what gives the rail its weight. Damped per frame, driven by scroll delta. */
const LAG_DAMPING = 0.8;
const LAG_GAIN = 0.3;
const LAG_MAX_PX = 28;

/* A card reveals once its left edge crosses this fraction of the viewport,
   and successive reveals are held apart so they read as a sequence. */
const REVEAL_AT_VW = 0.75;
const REVEAL_STAGGER_MS = 350;

/* Horizontal swipe distance equal to one card transition, as a fraction of
   viewport width — used to convert a touch drag into the vertical scroll that
   actually drives the rail. */
const SWIPE_SPAN_VW = 0.7;

export function HorizontalCards({
  cards,
  id,
  ariaLabel,
}: {
  cards: readonly HorizontalCard[];
  id?: string;
  ariaLabel?: string;
}) {
  const trackRef = React.useRef<HTMLElement>(null);
  const rowRef = React.useRef<HTMLDivElement>(null);
  const slotRefs = React.useRef<(HTMLDivElement | null)[]>([]);
  const cardRefs = React.useRef<(HTMLElement | null)[]>([]);

  React.useEffect(() => {
    const track = trackRef.current;
    const row = rowRef.current;
    if (!track || !row) return;
    // Reduced motion keeps the CSS fallback: an ordinary swipeable rail with
    // every card already visible, and no pinned track to scroll through.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const count = cards.length;
    const revealed = new Array<boolean>(count).fill(false);
    let lag = 0;
    let lastDepth = 0;
    let nextRevealAt = 0;
    let frame = 0;
    let velocity = 0;

    const draw = () => {
      const viewportW = window.innerWidth;
      const travel = track.offsetHeight - window.innerHeight;
      const depth = Math.max(0, -track.getBoundingClientRect().top);
      velocity = depth - lastDepth;
      lastDepth = depth;

      const first = slotRefs.current[0];
      const last = slotRefs.current[count - 1];
      if (first && last && travel > 0) {
        // Measured from the DOM rather than recomputed from card width, gap and
        // padding: the CSS owns those, and duplicating them here is how the two
        // drift apart.
        const from = viewportW / 2 - (first.offsetLeft + first.offsetWidth / 2);
        const to = viewportW / 2 - (last.offsetLeft + last.offsetWidth / 2);
        const progress = Math.min(1, depth / travel);
        row.style.transform = `translateX(${(from + progress * (to - from)).toFixed(2)}px)`;
      }

      lag =
        travel > 0 && depth <= travel
          ? Math.max(
              -LAG_MAX_PX,
              Math.min(LAG_MAX_PX, lag * LAG_DAMPING + velocity * LAG_GAIN)
            )
          : lag * LAG_DAMPING;

      for (let i = 0; i < count; i += 1) {
        const slot = slotRefs.current[i];
        if (slot) {
          slot.style.transform = `translateX(${(lag * (i + 1)).toFixed(2)}px)`;
        }
      }

      const now = performance.now();
      for (let i = 0; i < count; i += 1) {
        if (revealed[i]) continue;
        const card = cardRefs.current[i];
        if (!card) continue;
        if (card.getBoundingClientRect().left >= viewportW * REVEAL_AT_VW) continue;
        if (now < nextRevealAt) break;
        revealed[i] = true;
        nextRevealAt = now + REVEAL_STAGGER_MS;
        card.dataset.revealed = "true";
      }

      frame = window.requestAnimationFrame(draw);
    };

    // The loop reads layout every frame, so it only runs while the section is
    // anywhere near the viewport rather than for the life of the page.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !frame) {
          frame = window.requestAnimationFrame(draw);
        } else if (!entry.isIntersecting && frame) {
          window.cancelAnimationFrame(frame);
          frame = 0;
        }
      },
      { rootMargin: "100% 0px" }
    );
    observer.observe(track);

    /* Touch: a horizontal drag should advance the rail, but the rail is driven
       by vertical scroll — so translate the drag into the scroll it implies.
       The axis is locked on the first 10px so vertical flicks still scroll. */
    let startX = 0;
    let startY = 0;
    let startScroll = 0;
    let axis: "unknown" | "horizontal" | "vertical" = "unknown";

    const onTouchStart = (event: TouchEvent) => {
      const travel = track.offsetHeight - window.innerHeight;
      const depth = Math.max(0, -track.getBoundingClientRect().top);
      if (depth <= 0 || depth >= travel) return;
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      startScroll = window.scrollY;
      axis = "unknown";
    };

    const onTouchMove = (event: TouchEvent) => {
      const dx = event.touches[0].clientX - startX;
      const dy = event.touches[0].clientY - startY;
      if (axis === "unknown" && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
        axis = Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
      }
      if (axis !== "horizontal") return;
      if (event.cancelable) event.preventDefault();

      const travel = track.offsetHeight - window.innerHeight;
      const perPixel =
        travel /
        Math.max(1, count - 1) /
        Math.max(1, window.innerWidth * SWIPE_SPAN_VW);
      window.scrollTo({ top: startScroll - dx * perPixel });
    };

    track.addEventListener("touchstart", onTouchStart, { passive: true });
    track.addEventListener("touchmove", onTouchMove, { passive: false });

    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      track.removeEventListener("touchstart", onTouchStart);
      track.removeEventListener("touchmove", onTouchMove);
    };
  }, [cards.length]);

  return (
    <section
      id={id}
      ref={trackRef}
      aria-label={ariaLabel}
      className="sp-hiw"
      /* One transition's worth of scroll per gap between cards, plus the one
         viewport the pinned panel itself occupies. */
      style={{
        height: `calc(${(cards.length - 1) * VH_PER_TRANSITION}vh + 100vh)`,
      }}
    >
      <div className="sp-hiw__pin">
        <div className="sp-hiw__viewport">
          <div ref={rowRef} className="sp-hiw__row">
            {cards.map((card, i) => (
              <div
                key={card.id}
                className="sp-hiw__slot"
                ref={(node) => {
                  slotRefs.current[i] = node;
                }}
              >
                <article
                  className="sp-hiw__card"
                  ref={(node) => {
                    cardRefs.current[i] = node;
                  }}
                >
                  <div
                    className="sp-hiw__panel"
                    data-tint={card.tint ?? "muted"}
                  >
                    {card.panel}
                  </div>
                  <div className="sp-hiw__text">
                    <h3 className="sp-hiw__title">
                      <span className="sp-hiw__icon" aria-hidden>
                        {card.icon}
                      </span>
                      {card.title}
                    </h3>
                    <p className="sp-hiw__desc">{card.description}</p>
                  </div>
                </article>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
