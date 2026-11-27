import * as React from "react";
import { cn } from "@/lib/utils/cn";
import { BrandMark } from "@/components/brand/logo";

/* Container — consistent gutter and max-width across every marketing section. */
export function Container({
  className,
  children,
  size = "default",
}: {
  className?: string;
  children: React.ReactNode;
  size?: "default" | "narrow" | "wide";
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-6 sm:px-8",
        size === "narrow" && "max-w-3xl",
        size === "default" && "max-w-6xl",
        size === "wide" && "max-w-7xl",
        className
      )}
    >
      {children}
    </div>
  );
}

/* Section — vertical rhythm wrapper. */
export function Section({
  className,
  children,
  id,
  tone = "default",
}: {
  className?: string;
  children: React.ReactNode;
  id?: string;
  tone?: "default" | "muted" | "inverted";
}) {
  return (
    <section
      id={id}
      className={cn(
        "relative py-20 sm:py-28",
        tone === "muted" && "bg-muted/40",
        tone === "inverted" && "bg-foreground text-background",
        className
      )}
    >
      {children}
    </section>
  );
}

/* Eyebrow — small tracking-wide label that introduces a section heading. */
export function Eyebrow({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary",
        className
      )}
    >
      {children}
    </span>
  );
}

/* SectionHeading — title + optional eyebrow + description block. */
export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "center",
  className,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  align?: "center" | "left";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4",
        align === "center" && "mx-auto max-w-3xl items-center text-center",
        align === "left" && "max-w-2xl items-start text-left",
        className
      )}
    >
      {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
      <h2 className="text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-[2.75rem] lg:leading-[1.1]">
        {title}
      </h2>
      {description ? (
        <p className="text-balance text-base text-muted-foreground sm:text-lg">
          {description}
        </p>
      ) : null}
    </div>
  );
}

/* GradientText — kept as a named export for backwards compatibility, but the
   gradient was retired in the redesign. The text now renders in the solid
   primary color, matching the surrounding editorial tone. */
export function GradientText({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <span className={cn("text-primary", className)}>{children}</span>;
}

/* Wordmark — the StorePilot logo lockup, reused in header/footer. The
   green-tile mark is self-contained, so both variants share it. */
export function Wordmark({
  className,
  variant = "default",
}: {
  className?: string;
  variant?: "default" | "inverted";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 font-semibold tracking-tight",
        className
      )}
    >
      <BrandMark size={32} />
      <span className="text-lg">
        Store
        <span className={variant === "default" ? "text-primary" : undefined}>
          Pilot
        </span>
      </span>
    </span>
  );
}

/* CheckBullet — solid check mark used in feature lists. Squared off so it
   reads as a typographic mark rather than a floating pill. */
export function CheckBullet({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span
        aria-hidden
        className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-primary/10 text-primary"
      >
        <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none">
          <path
            d="M2 6.5L4.7 9 10 3"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="text-sm leading-relaxed text-muted-foreground">
        {children}
      </span>
    </li>
  );
}
