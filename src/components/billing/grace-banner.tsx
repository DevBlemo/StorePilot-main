"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useSubscription } from "@/components/providers/subscription-provider";

/**
 * Grace-period banner. Shown across the dashboard while a subscription is
 * past_due but still inside its 3-day grace window — full access continues,
 * but the warning gets more prominent as the days run out. Renders nothing
 * outside the grace state.
 */
export function GraceBanner() {
  const { state, graceDaysLeft, planCode } = useSubscription();
  if (state !== "grace") return null;

  const days = graceDaysLeft ?? 0;
  // Escalate: amber with a day or more left, red on the final day.
  const urgent = days <= 1;

  const renewHref = planCode ? `/checkout/${planCode}` : "/settings/billing";

  const timeLeft =
    days <= 0
      ? "today"
      : days === 1
        ? "in 1 day"
        : `in ${days} days`;

  return (
    <div
      className={cn(
        "flex flex-col gap-2 border-b px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between lg:px-6",
        urgent
          ? "border-destructive/30 bg-danger-subtle text-destructive"
          : "border-warning/30 bg-warning-subtle text-warning"
      )}
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>
          <strong>Your subscription has expired.</strong> Access ends {timeLeft}.
          Renew now to avoid losing access to your POS and business tools.
        </span>
      </div>
      <Link
        href={renewHref}
        className={cn(
          "inline-flex w-fit items-center justify-center rounded-md px-3 py-1.5 text-xs font-semibold",
          urgent
            ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
            : "bg-warning text-background hover:bg-warning/90"
        )}
      >
        Renew subscription
      </Link>
    </div>
  );
}
