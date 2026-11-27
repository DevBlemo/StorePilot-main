import Link from "next/link";
import { Poppins } from "next/font/google";
import Image from "next/image";

/* "It is easy to get started" — closing CTA replicated from the reference:
   white field, a large rounded-geometric headline with two pill buttons on
   the left, and a laptop mockup on the right showing the real StorePilot
   dashboard (public/images/laptop.png — the PNG includes the laptop frame).
   Ink #262b40 matches the reference's desaturated navy. */

const poppins = Poppins({ subsets: ["latin"], weight: ["500", "600"] });

const INK = "#262b40";

export function EasyStart() {
  return (
    <section id="get-started" className="bg-white py-24 lg:py-32">
      <div className="mx-auto grid w-full max-w-7xl items-center gap-14 px-6 sm:px-8 lg:grid-cols-[5fr_6fr] lg:gap-10">
        <div className={poppins.className}>
          <h2
            className="text-balance text-4xl font-medium tracking-tight sm:text-5xl lg:text-[3.4rem] lg:leading-[1.15]"
            style={{ color: INK }}
          >
            It is easy to get started
          </h2>
          <div className="mt-10 flex flex-wrap items-center gap-5">
            <Link
              href="/demo"
              className="inline-flex h-[54px] items-center justify-center rounded-full px-12 text-lg font-medium text-white transition-colors hover:opacity-90"
              style={{ backgroundColor: INK }}
            >
              See in Action
            </Link>
            <Link
              href="/contact"
              className="inline-flex h-[54px] items-center justify-center rounded-full border bg-white px-12 text-lg font-medium transition-colors hover:bg-slate-50"
              style={{ borderColor: INK, color: INK }}
            >
              Contact sales
            </Link>
          </div>
        </div>

        {/* The PNG is a complete laptop mockup (frame included), so it
            renders plain — no CSS bezel around it. */}
        <div className="mx-auto w-full max-w-[680px]">
          <Image
            src="/images/laptop.png"
            alt="StorePilot dashboard on a laptop"
            width={612}
            height={407}
            className="h-auto w-full"
          />
        </div>
      </div>
    </section>
  );
}
