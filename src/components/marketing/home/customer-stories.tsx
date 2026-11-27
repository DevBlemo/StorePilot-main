"use client";

import { useState } from "react";
import Link from "next/link";

/* Customer stories — expanding-card rail replicated from the reference:
   a dark section where the active story takes the full width and the rest
   collapse to 76px strips showing only their brand glyph. The rail is a CSS
   grid whose template animates (1fr ↔ 76px); card content sits at a fixed
   35rem width and fades/blurs in so text never reflows mid-animation.
   Below md it becomes a vertical accordion. Card colours and geometry are
   taken 1:1 from the reference. */

type Story = {
  company: string;
  tagline: string;
  quote: string;
  person: string;
  initials: string;
  bg: string;
  icon: React.ReactNode;
};

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "currentColor",
  "aria-hidden": true as const,
  className: "h-full w-full",
};

const stories: Story[] = [
  {
    company: "GreenLeaf Grocers",
    tagline: "Kept three tills selling through a full day of power cuts.",
    quote:
      "When ECG goes off and MTN flakes out, my cashier doesn't even notice. Sales keep going, and by the time I open the dashboard at home, everything's already reconciled.",
    person: "Akosua Mensah, Owner, GreenLeaf Grocers",
    initials: "AM",
    bg: "#4a7a11",
    icon: (
      <svg {...iconProps}>
        <path d="M13.06.83c.4 2.86-.87 4.75-2.36 6.34-1.63 1.75-3.44 3.6-3.44 6.6a6.74 6.74 0 0 0 13.48.23c1-1.06 1.66-2.5 1.66-4.08 0-1.3-.4-2.5-1.03-3.62-.02.9-.5 1.72-1.29 2.16.13-.45.2-.93.2-1.42A6.75 6.75 0 0 0 17.5 2.3c.03.3.04.6.04.9 0 1.06-.4 2.03-1.05 2.77C15.9 3.9 14.75 2.1 13.06.83ZM12 21.4c-1.63 0-2.95-1.1-2.95-2.72 0-1.4 1.32-3.7 2.95-3.7s2.95 2.3 2.95 3.7c0 1.62-1.32 2.72-2.95 2.72Z" />
      </svg>
    ),
  },
  {
    company: "Korle Pharma",
    tagline: "From spreadsheets and WhatsApp to three branches in one weekend.",
    quote:
      "We migrated three branches from a spreadsheet-and-WhatsApp setup in a single weekend. The CSV importer was honestly the make-or-break, and it just worked.",
    person: "Kwame Boateng, Operations, Korle Pharma",
    initials: "KB",
    bg: "#B95532",
    icon: (
      <svg {...iconProps}>
        <path d="M21.5 2.5 8.2 13.2 2.5 10.9 21.5 2.5Zm0 0L15 21.4l-4.9-6.6L21.5 2.5Zm-11.9 8.6 1.6 4.4-2.7-1.1 1.1-3.3Z" />
      </svg>
    ),
  },
  {
    company: "Adinkra Mart",
    tagline: "Same-day numbers from every branch, Kumasi included.",
    quote:
      "Head office finally gets real numbers from Kumasi the same day. The branch P&L view is what convinced our accountant.",
    person: "Esi Owusu, CFO, Adinkra Mart",
    initials: "EO",
    bg: "#34372D",
    icon: (
      <svg {...iconProps}>
        <path d="M7.2 3h6.6v3.4H8.6a2.2 2.2 0 0 0-2.2 2.2V17H3V7.2A4.2 4.2 0 0 1 7.2 3Zm9.6 18h-6.6v-3.4h5.2a2.2 2.2 0 0 0 2.2-2.2V7h3.4v9.8a4.2 4.2 0 0 1-4.2 4.2Z" />
      </svg>
    ),
  },
  {
    company: "Chop Time",
    tagline: "Three kitchens, one menu, zero double entry.",
    quote:
      "Lunch rush used to mean paper tickets and shouting. Now orders hit the kitchen the second the cashier taps done, and my evening close-out takes five minutes.",
    person: "Nana Adjei, Managing Director, Chop Time",
    initials: "NA",
    bg: "linear-gradient(to bottom left, #ff8800 0%, #b35f00 100%)",
    icon: (
      <svg {...iconProps}>
        <path
          fillRule="evenodd"
          d="M12 1l1.8 6.2L20 4l-3.2 5.6L23 12l-6.2 1.8L20 20l-5.6-3.2L12 23l-1.8-6.2L4 20l3.2-5.6L1 12l6.2-1.8L4 4l5.6 3.2L12 1Zm0 8.5 2.2 1.3v2.4L12 14.5l-2.2-1.3v-2.4L12 9.5Z"
        />
      </svg>
    ),
  },
  {
    company: "Savanna Supplies",
    tagline: "Warehouse counts that finally match the shelves.",
    quote:
      "We count stock once a month instead of every week. Between stocktakes, StorePilot's numbers are the numbers — my team stopped arguing with the books.",
    person: "Fatima Alhassan, General Manager, Savanna Supplies",
    initials: "FA",
    bg: "12130F§",
    icon: (
      <svg {...iconProps}>
        <path d="M3 19v-6.9a4.6 4.6 0 0 1 8.3-2.7 4.6 4.6 0 0 1 8.3 2.7V19h-3.4v-6.9a1.7 1.7 0 0 0-3.4 0V19h-3.4v-6.9a1.7 1.7 0 0 0-3.4 0V19H3Z" />
      </svg>
    ),
  },
];

/* easeOutQuint — covers most of the distance early, then settles gently.
   The rail takes 700ms; incoming content waits 120ms so it eases in while
   the card is already opening, and outgoing content drops away fast. */
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const RAIL_MS = 900;

function Attribution({ story }: { story: Story }) {
  return (
    <div className="mb-4 flex items-center gap-2.5">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-[10px] font-semibold text-white ring-1 ring-white/30">
        {story.initials}
      </span>
      <p className="text-xs text-white/65">{story.person}</p>
    </div>
  );
}

export function CustomerStories() {
  const [active, setActive] = useState(0);

  return (
    <section id="customer-stories" className="bg-[#121212] py-24">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-16 px-6 sm:px-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <h2 className="max-w-xl text-2xl text-[#898989] md:text-4xl">
            How leading businesses
            <br />
            <span className="text-[#fafafa]">are running on StorePilot</span>
          </h2>
          <Link
            href="/case-studies"
            className="text-sm text-[#b4b4b4] underline hover:text-white"
          >
            More customer stories
          </Link>
        </div>

        {/* Desktop: the animating rail. */}
        <div
          className="hidden min-h-120 gap-2 md:grid"
          style={{
            gridTemplateColumns: stories
              .map((_, i) => (i === active ? "1fr" : "76px"))
              .join(" "),
            transition: `grid-template-columns ${RAIL_MS}ms ${EASE}`,
          }}
        >
          {stories.map((s, i) => {
            const open = i === active;
            return (
              <div
                key={s.company}
                role="button"
                tabIndex={0}
                aria-expanded={open}
                aria-label={s.company}
                onClick={() => setActive(i)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setActive(i);
                  }
                }}
                className="flex cursor-pointer flex-col items-start gap-8 overflow-hidden rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                style={{
                  background: s.bg,
                  padding: open ? "32px" : "32px 22px",
                  boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.12)",
                  transition: `padding ${RAIL_MS}ms ${EASE}`,
                }}
              >
                <div className="h-8 w-8 shrink-0 text-white">{s.icon}</div>
                <div
                  className="flex w-140 flex-1 flex-col gap-1.5"
                  aria-hidden={!open}
                  inert={!open}
                  style={{
                    opacity: open ? 1 : 0,
                    filter: open ? "blur(0px)" : "blur(2px)",
                    transition: open
                      ? `opacity 500ms ${EASE} 120ms, filter 500ms ${EASE} 120ms`
                      : "opacity 220ms ease-out, filter 220ms ease-out",
                  }}
                >
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium text-white">{s.company}</p>
                    <p className="text-pretty text-xs leading-relaxed text-white/60">
                      {s.tagline}
                    </p>
                  </div>
                  <div className="mt-auto flex flex-col gap-4">
                    <p className="text-balance text-2xl font-normal leading-snug text-white">
                      {s.quote}
                    </p>
                    <Attribution story={s} />
                    <Link
                      href="/case-studies"
                      className="text-xs text-white/70 underline"
                      onClick={(e) => e.stopPropagation()}
                    >
                      Read the story &rarr;
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Mobile: vertical accordion — collapsed cards show only the glyph. */}
        <div className="flex flex-col gap-2 md:hidden">
          {stories.map((s, i) => {
            const open = i === active;
            return (
              <div
                key={s.company}
                role="button"
                tabIndex={0}
                aria-expanded={open}
                aria-label={s.company}
                onClick={() => setActive(i)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setActive(i);
                  }
                }}
                className="flex cursor-pointer flex-col gap-4 overflow-hidden rounded-lg p-5 text-left outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-white/40"
                style={{
                  background: s.bg,
                  boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.12)",
                }}
              >
                <div className="h-6 w-6 shrink-0 text-white">{s.icon}</div>
                {open && (
                  <div className="flex flex-1 flex-col gap-3">
                    <div>
                      <p className="text-sm font-medium text-white">
                        {s.company}
                      </p>
                      <p className="mt-0.5 text-xs text-white/60">{s.tagline}</p>
                    </div>
                    <p className="text-pretty text-xl font-normal leading-snug text-white">
                      {s.quote}
                    </p>
                    <Attribution story={s} />
                    <Link
                      href="/case-studies"
                      className="text-xs text-white/70 underline"
                      onClick={(e) => e.stopPropagation()}
                    >
                      Read the story &rarr;
                    </Link>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
