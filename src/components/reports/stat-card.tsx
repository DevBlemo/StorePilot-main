"use client";

import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";

/**
 * Shared report stat card — same DOM as the landing page's inline cards.
 * With `href`, the whole card becomes a drill-through link.
 */
export function StatCard({
  icon: Icon,
  label,
  value,
  href,
  valueClassName,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  href?: string;
  valueClassName?: string;
}) {
  const card = (
    <Card className={cn(href && "transition-colors hover:bg-accent/40")}>
      <CardContent className="p-4 sm:p-6">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="type-label text-muted-foreground">{label}</p>
          <Icon className="h-5 w-5 shrink-0 text-muted-foreground" />
        </div>
        <p className={cn("text-xl font-semibold tracking-tight break-words sm:text-2xl", valueClassName)}>{value}</p>
      </CardContent>
    </Card>
  );

  if (!href) return card;
  return <Link href={href}>{card}</Link>;
}
