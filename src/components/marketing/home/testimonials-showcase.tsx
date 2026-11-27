"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

/* Testimonials — replicated from the reference: a dark charcoal panel with
   large rounded corners inset from the page, a scribble-circled label, a
   big light heading, circular prev/next controls, and a rail of warm
   off-white cards staggered vertically (0 / 96px / 32px repeating). The
   rail is a scroll-snap carousel — arrows scroll it one card at a time and
   it swipes natively on touch. */

type Voice = {
  quote: string;
  name: string;
  role: string;
  initials: string;
};

const voices: Voice[] = [
  {
    quote:
      "As the owner of a busy grocery, I appreciate that StorePilot keeps selling through power cuts and patchy data. It has simplified our day-to-day operations and given us real peace of mind.",
    name: "Akosua Mensah",
    role: "Owner, GreenLeaf Grocers",
    initials: "AM",
  },
  {
    quote:
      "StorePilot has been a game-changer for our pharmacy. The CSV importer let us move three branches in one weekend.",
    name: "Kwame Boateng",
    role: "Operations Lead, Korle Pharma",
    initials: "KB",
  },
  {
    quote:
      "Working with StorePilot has transformed how I run head office. Same-day numbers from every branch and a P&L view per location means I stopped chasing spreadsheets entirely.",
    name: "Esi Owusu",
    role: "CFO, Adinkra Mart",
    initials: "EO",
  },
  {
    quote:
      "Orders hit the kitchen the second the cashier taps done. Lunch rush went from paper tickets and shouting to a five-minute evening close-out.",
    name: "Nana Adjei",
    role: "Managing Director, Chop Time",
    initials: "NA",
  },
  {
    quote:
      "Between stocktakes, StorePilot's numbers are the numbers. My warehouse team finally stopped arguing with the books.",
    name: "Fatima Alhassan",
    role: "General Manager, Savanna Supplies",
    initials: "FA",
  },
  {
    quote:
      "The till just works. Offline queueing means I never tell a customer to wait for the network, and my shift closes itself.",
    name: "Yaw Darko",
    role: "Head Cashier, GreenLeaf Grocers",
    initials: "YD",
  },
];

/* Decorative card glyphs, cycled: arch, donut, pinwheel. */
const GLYPHS = [
  <svg key="arch" viewBox="0 0 40 40" fill="#252940" aria-hidden className="h-10 w-10">
    <path d="M2 38V20a18 18 0 0 1 36 0v18H28V20a8 8 0 0 0-16 0v18Z" />
  </svg>,
  <svg key="donut" viewBox="0 0 40 40" fill="none" aria-hidden className="h-10 w-10">
    <circle cx="20" cy="20" r="12" stroke="#252940" strokeWidth="10" />
  </svg>,
  <svg key="pinwheel" viewBox="0 0 40 40" fill="#252940" aria-hidden className="h-10 w-10">
    <path d="M20 20C14 8 8 6 2 8c4 8 10 11 18 12C8 26 6 32 8 38c8-4 11-10 12-18 6 12 12 14 18 12-4-8-10-11-18-12 12-6 14-12 12-18-8 4-11 10-12 18Z" />
  </svg>,
];

/* Hand-drawn scribble ring around the label. */
function Scribble() {
  return (
    <svg
      viewBox="0 0 190 64"
      fill="none"
      aria-hidden
      className="pointer-events-none absolute -inset-x-4 -inset-y-3 h-[calc(100%+24px)] w-[calc(100%+32px)]"
      preserveAspectRatio="none"
    >
      <path
        d="M14 34C12 18 52 7 98 6c44-1 82 8 84 22 2 15-34 26-80 28C58 58 12 52 10 38 8 27 28 14 60 10"
        stroke="#d8e64a"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M22 20C40 10 70 5 104 6"
        stroke="#d8e64a"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.7"
      />
    </svg>
  );
}

const STAGGER = ["lg:mt-0", "lg:mt-24", "lg:mt-8"];

export function TestimonialsShowcase() {
  const railRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(true);

  const updateArrows = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft < el.scrollWidth - el.clientWidth - 4);
  }, []);

  useEffect(() => {
    updateArrows();
    const onResize = () => updateArrows();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [updateArrows]);

  function scrollByCard(dir: 1 | -1) {
    const el = railRef.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>("[data-card]");
    const step = card ? card.offsetWidth + 24 : el.clientWidth / 3;
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  }

  const arrowClass =
    "flex h-11 w-11 items-center justify-center rounded-full bg-[#2c2c2b] text-white transition-all hover:bg-[#232322] disabled:cursor-default disabled:opacity-40";

  return (
    <section id="testimonials" className="bg-white px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-[1760px] rounded-[40px] bg-[#3a3a38] px-6 py-12 sm:px-12 sm:py-16 lg:px-16">
        <span className="relative inline-block text-[17px] text-white">
          Testimonials
          <Scribble />
        </span>

        <div className="mt-10 flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <h2 className="text-4xl font-light leading-[1.15] text-white sm:text-5xl lg:text-[62px]">
            What Our Users
            <br />
            Say About StorePilot
          </h2>
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              aria-label="Previous testimonials"
              onClick={() => scrollByCard(-1)}
              disabled={!canPrev}
              className={arrowClass}
            >
              <ArrowLeft className="h-5 w-5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              aria-label="Next testimonials"
              onClick={() => scrollByCard(1)}
              disabled={!canNext}
              className={arrowClass}
            >
              <ArrowRight className="h-5 w-5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div
          ref={railRef}
          onScroll={updateArrows}
          className="mt-10 flex snap-x snap-mandatory sm:mt-16 items-start gap-6 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {voices.map((v, i) => (
            <figure
              key={v.name}
              data-card
              className={`flex min-h-[420px] shrink-0 basis-full snap-start flex-col rounded-3xl bg-[#efede6] p-7 sm:basis-[calc(50%-12px)] lg:basis-[calc(33.333%-16px)] ${STAGGER[i % 3]}`}
            >
              <div className={i % 3 === 1 ? "mt-14" : ""}>{GLYPHS[i % 3]}</div>
              <blockquote className="mt-10 text-[17px] leading-relaxed text-[#3f4350]">
                {v.quote}
              </blockquote>
              <figcaption className="mt-auto flex items-center gap-3 pt-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#252940]/15 text-sm font-semibold text-[#252940]">
                  {v.initials}
                </span>
                <div>
                  <p className="text-[17px] font-semibold text-[#252940]">
                    {v.name}
                  </p>
                  <p className="text-[15px] text-[#9b9b93]">{v.role}</p>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
