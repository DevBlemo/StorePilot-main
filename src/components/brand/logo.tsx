import Image from "next/image";
import { cn } from "@/lib/utils/cn";

/**
 * StorePilot brand primitives — the ONLY way the logo enters the UI.
 * Assets live in /public/logos (mark.svg = green tile, mark-mono.svg =
 * green outline for light surfaces). Change the brand there, not here.
 */

export function BrandMark({
  size = 32,
  mono = false,
  className,
}: {
  size?: number;
  /** Green outline on transparent — for white/light surfaces like emails. */
  mono?: boolean;
  className?: string;
}) {
  return (
    <Image
      src={mono ? "/logos/mark-mono.svg" : "/logos/mark.svg"}
      width={size}
      height={size}
      alt="StorePilot"
      className={cn("shrink-0", className)}
      priority
      // SVGs are vectors — nothing to optimize, and next/image refuses to
      // proxy them without dangerouslyAllowSVG. Serve the file directly.
      unoptimized
    />
  );
}

export function BrandLockup({
  size = 30,
  /** Two-tone colors the "Pilot" half brand-green — disable on green grounds. */
  twoTone = true,
  className,
  textClassName,
}: {
  size?: number;
  twoTone?: boolean;
  className?: string;
  textClassName?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <BrandMark size={size} />
      <span
        className={cn(
          "whitespace-nowrap font-bold tracking-tight",
          textClassName
        )}
      >
        Store
        <span className={twoTone ? "text-primary" : undefined}>Pilot</span>
      </span>
    </span>
  );
}
