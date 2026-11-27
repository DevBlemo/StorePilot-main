"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Clock, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { closeSupportSessionAction } from "@/lib/admin/support-sessions-actions";
import { toast } from "@/lib/toast";
import type { SupportSession } from "@/types/database";
import { adminPath } from "@/lib/admin/paths";

interface Props {
  session: SupportSession;
  /** The target org's display name, fetched server-side and passed in. */
  orgName: string;
}

/**
 * Persistent banner shown across the entire admin shell whenever the
 * caller has an active support session. The point is psychological:
 * an admin must never forget they're operating inside someone's data.
 *
 * The countdown ticks client-side every second. Once it hits zero we
 * trigger a router refresh so the layout re-evaluates the session
 * (which will now read as expired → banner disappears).
 */
export function SupportSessionBanner({ session, orgName }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  // Client-side ticker for the countdown. Server returns the absolute
  // expires_at; we recompute remaining seconds locally.
  const expiresMs = new Date(session.expires_at).getTime();
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const remainingMs = Math.max(0, expiresMs - now);
  const remainingMin = Math.floor(remainingMs / 60000);
  const remainingSec = Math.floor((remainingMs % 60000) / 1000);
  const expired = remainingMs === 0;

  // When the timer hits zero, ping the server so the layout drops the
  // banner. We do this once per expiry, not every tick.
  useEffect(() => {
    if (expired) router.refresh();
  }, [expired, router]);

  const onEnd = () => {
    startTransition(async () => {
      const res = await closeSupportSessionAction(session.id, "ended_from_banner");
      if (!res.ok) {
        toast.error("Couldn't end the support session", {
          description: res.error,
        });
        return;
      }
      toast.success("Support session ended");
      router.refresh();
    });
  };

  if (expired) return null;

  return (
    <div className="border-b border-warning/30 bg-warning-subtle text-warning">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-xs sm:px-6">
        <div className="flex min-w-0 items-center gap-2 font-medium">
          <Eye className="h-4 w-4 shrink-0" />
          <span>
            Support session active for{" "}
            <Link
              href={adminPath(`/subscriptions/${session.target_org_id}`)}
              className="underline underline-offset-2 hover:no-underline"
            >
              {orgName}
            </Link>
          </span>
        </div>

        <span className="min-w-0 break-words text-warning/80">
          · {session.reason}
        </span>

        <div className="ml-auto flex items-center gap-3">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="h-3 w-3" />
            {remainingMin}m {remainingSec.toString().padStart(2, "0")}s
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onEnd}
            disabled={pending}
            className="h-9 gap-1 px-2 text-warning sm:h-7 hover:bg-warning/15 hover:text-warning"
          >
            {pending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <X className="h-3 w-3" />
            )}
            End session
          </Button>
        </div>
      </div>
    </div>
  );
}
