"use client";

import { useEffect, useRef, useState } from "react";
import { BrandMark } from "@/components/brand/logo";

/* Full-viewport black brand moment — the StorePilot lockup alone on an ink
   field, mirroring the reference's intro frame. Sits between the problem
   statement and the product reveal as a beat of quiet before the answer.
   The lockup fades up and settles once, the first time it scrolls into
   view — styles in globals.css (.mkt-interlude). */

export function BrandInterlude() {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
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
      { threshold: 0.45 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section
      ref={ref}
      aria-label="StorePilot"
      className={"mkt-interlude" + (visible ? " is-visible" : "")}
    >
      <span className="mkt-interlude__lockup">
        <BrandMark size={112} className="mkt-interlude__mark" />
        <span className="mkt-interlude__word">StorePilot</span>
      </span>
    </section>
  );
}
