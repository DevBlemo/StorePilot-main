"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

/* Pre-footer explore cards — two near-full-bleed white cards that flood
   green on hover while the arrow chip inverts to black, the resting arrow
   flies out along the ↗ diagonal as its twin flies in from the opposite
   corner, and the label rolls over itself. All measurements, colours and
   timings mirror the reference design 1:1 — see `.mkt-more` in globals.css
   for the full choreography. */

const CARDS = [
  { title: "Product", label: "Explore", href: "/features" },
  { title: "Contact Us", label: "Get in Touch", href: "/contact" },
];

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width={16}
      height={16}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M2.5 13.5L13.5 2.5M13.5 2.5H4.5M13.5 2.5V11.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ExploreCta() {
  const listRef = useRef<HTMLUListElement>(null);
  const [visible, setVisible] = useState(false);

  // The entrance fade plays once, the first time the cards scroll into view.
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section aria-label="Explore StorePilot" className="bg-muted/40">
      <ul
        ref={listRef}
        className={"mkt-more" + (visible ? " is-visible" : "")}
      >
        {CARDS.map((card) => (
          <li key={card.title} className="mkt-more__item">
            <Link href={card.href} className="mkt-more__link">
              <h2 className="mkt-more__title">{card.title}</h2>
              <span className="mkt-more__cta">
                <span className="mkt-more__cta-text">
                  <span className="mkt-more__cta-roll">
                    <span>{card.label}</span>
                    <span aria-hidden="true">{card.label}</span>
                  </span>
                </span>
                <span className="mkt-more__cta-arrow">
                  <ArrowIcon />
                  <ArrowIcon />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
