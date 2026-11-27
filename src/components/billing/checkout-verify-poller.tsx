"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { syncCheckoutStatus } from "@/lib/billing/subscription-checkout";
import { useInvalidateCapabilities } from "@/lib/capabilities/hooks";
import { toast } from "@/lib/toast";

const POLL_INTERVAL_MS = 3_000;
const MAX_ELAPSED_MS = 120_000;

/**
 * Return page after the Harpoon hosted checkout. Re-verifies the transaction
 * directly with the gateway (syncCheckoutStatus provisions on a confirmed
 * success — it doesn't just wait on the webhook), then unlocks and sends the
 * customer to the now-accessible dashboard.
 */
export function CheckoutVerifyPoller({
  reference,
  planCode,
}: {
  reference: string;
  planCode: string;
}) {
  const router = useRouter();
  const invalidateCapabilities = useInvalidateCapabilities();
  const [status, setStatus] = useState<"pending" | "succeeded" | "failed">("pending");
  const [timedOut, setTimedOut] = useState(false);

  const succeed = useCallback(() => {
    setStatus("succeeded");
    // The page redirects in a moment; the toast carries the confirmation
    // across to the dashboard.
    toast.success("Payment confirmed", {
      description: "Your plan is now active.",
    });
    invalidateCapabilities();
    router.refresh();
    setTimeout(() => router.replace("/overview"), 900);
  }, [invalidateCapabilities, router]);

  const startedAt = useRef(0);
  useEffect(() => {
    if (status !== "pending") return;
    startedAt.current = Date.now();
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      const res = await syncCheckoutStatus(reference);
      if (cancelled) return;
      if (res.status === "succeeded") return succeed();
      if (res.status === "failed") return setStatus("failed");
      if (Date.now() - startedAt.current > MAX_ELAPSED_MS) return setTimedOut(true);
      setTimeout(tick, POLL_INTERVAL_MS);
    };
    const t = setTimeout(tick, 500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [reference, status, succeed]);

  if (status === "succeeded") {
    return (
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div>
          <p className="font-medium text-foreground">Payment confirmed.</p>
          <p className="text-sm text-muted-foreground">Unlocking your workspace…</p>
        </div>
      </div>
    );
  }

  if (status === "failed") {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <div>
            <p className="font-medium text-foreground">Payment not completed.</p>
            <p className="text-sm text-muted-foreground">
              No money was taken. You can try again, or use a different number.
            </p>
          </div>
        </div>
        <Button asChild>
          <Link href={`/checkout/${planCode}`}>Try again</Link>
        </Button>
      </div>
    );
  }

  if (timedOut) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div>
            <p className="font-medium text-foreground">Taking longer than expected.</p>
            <p className="text-sm text-muted-foreground">
              If you&apos;ve completed the payment it will activate shortly.
              Refresh this page, or check{" "}
              <Link href="/settings/billing" className="underline">
                Billing
              </Link>{" "}
              in a minute.
            </p>
          </div>
        </div>
        <Button onClick={() => router.refresh()} variant="outline">
          Refresh
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <Loader2 className="h-5 w-5 animate-spin text-primary" />
      <div>
        <p className="font-medium text-foreground">Confirming your payment…</p>
        <p className="text-sm text-muted-foreground">
          We&apos;ll unlock your plan as soon as it clears.
        </p>
      </div>
    </div>
  );
}
