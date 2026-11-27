import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

/**
 * An empty state in the ReelsFrame manner: a line-art illustration (or a
 * quiet icon), a headline in the title style, one sentence, and the actions —
 * no card around it. The illustrations are black line drawings; in dark mode
 * they're inverted so the line stays the text colour.
 */
export function EmptyState({
  illustration,
  icon,
  title,
  description,
  actions,
  className,
}: {
  /** A file in /public/illustrations, e.g. "clients-empty.png". */
  illustration?: string;
  /** Used instead of an illustration for smaller states (no results). */
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-12 text-center", className)}>
      {illustration ? (
        <Image
          src={`/illustrations/${illustration}`}
          alt=""
          width={200}
          height={200}
          className="mb-6 h-auto w-40 select-none dark:invert sm:w-48"
          priority={false}
        />
      ) : icon ? (
        <div className="mb-4 text-muted-foreground [&_svg]:size-10">{icon}</div>
      ) : null}
      <h3 className="type-title text-foreground">{title}</h3>
      {description && (
        <p className="mt-2 max-w-[44ch] text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      {actions && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{actions}</div>
      )}
    </div>
  );
}
