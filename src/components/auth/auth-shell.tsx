import Link from "next/link";
import { BrandMark } from "@/components/brand/logo";

const TINT = "bg-[color-mix(in_srgb,var(--brand-accent)_45%,white)]";

/**
 * The frame around every sign-in screen: a slanted brand panel on the left
 * from lg up, and the page's own form centred on the right. Below lg the panel
 * is hidden and each page shows its own small logo.
 *
 * The last headline line takes the accent colour. The panel stays dark green
 * in both themes, so its colours are fixed rather than theme tokens.
 */
export function AuthShell({
  headline = ["Run your", "store with", "StorePilot"],
  children,
}: {
  headline?: string[];
  children: React.ReactNode;
}) {
  const lastLine = headline.length - 1;

  return (
    <div className="flex min-h-dvh bg-background">
      <div aria-hidden className="fixed inset-x-0 top-0 z-20 flex h-2.5">
        <span className="w-[10%] bg-[color-mix(in_srgb,var(--brand-primary)_70%,black)]" />
        <span className="w-[35%] bg-(--brand-primary)" />
        <span className="w-[10%] bg-[#16210d]" />
        <span className="w-[20%] bg-(--brand-accent)" />
        <span className={`w-[25%] ${TINT}`} />
      </div>

      {/* Stays in view while a long form, such as sign up, scrolls beside it. */}
      <aside className="relative hidden bg-(--brand-secondary) text-white [clip-path:polygon(0_0,100%_0,83.4%_100%,0_100%)] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-1/2 lg:flex-col lg:self-start">
        <Link
          href="/"
          aria-label="StorePilot home"
          className="absolute left-9 top-9 flex items-center gap-2 rounded-lg transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white">
            <BrandMark size={26} mono />
          </span>
          <span className="text-xl font-bold">StorePilot</span>
        </Link>

        <div className="my-auto flex items-center gap-[2.6vw] pl-[5.5vw] pt-[8dvh] text-[clamp(3rem,5vw,5.5rem)]">
          <span aria-hidden className={`h-[2.4em] w-[0.09em] shrink-0 -skew-x-12 ${TINT}`} />
          <p className="font-[700] leading-[1.05] tracking-tight">
            {headline.map((line, i) => (
              <span
                key={line}
                className={i === lastLine ? "block text-(--brand-accent)" : "block"}
              >
                {line}
              </span>
            ))}
          </p>
        </div>
      </aside>

      <main className="flex w-full items-center justify-center px-4 py-10 lg:w-1/2 lg:py-12">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}
