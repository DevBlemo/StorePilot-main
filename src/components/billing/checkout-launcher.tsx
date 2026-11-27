"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Loader2,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Copy,
  Check,
  Smartphone,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  startSubscriptionCheckout,
  syncCheckoutStatus,
} from "@/lib/billing/subscription-checkout";
import { useInvalidateCapabilities } from "@/lib/capabilities/hooks";
import { toast } from "@/lib/toast";
import type { PaymentMethodInfo } from "@/lib/billing/gateway/types";
import type { BillingCycle } from "@/types/database";

const POLL_INTERVAL_MS = 4_000;
const MAX_POLL_MS = 10 * 60_000; // stop auto-polling after 10 minutes

type Session = {
  reference: string;
  hpnCode: string;
  checkoutUrl: string;
  amountCents: number;
  currency: string;
  paymentMethods: PaymentMethodInfo[];
};

/**
 * Full in-app HarpoonSMS checkout:
 *   1. Collect the payer's MoMo number.
 *   2. Initialise the payment and show the HPN code + pay instructions.
 *   3. Poll until the payment is verified, then unlock and go to Overview.
 * A "Pay on Harpoon's secure page" link is offered as a hosted fallback.
 */
export function CheckoutLauncher({
  planCode,
  cycle,
  planLabel,
}: {
  planCode: string;
  cycle: BillingCycle;
  planLabel: string;
}) {
  const router = useRouter();
  const invalidateCapabilities = useInvalidateCapabilities();

  const [step, setStep] = useState<"phone" | "pay" | "success">("phone");
  const [phone, setPhone] = useState("");
  const [pending, setPending] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const onSucceeded = useCallback(() => {
    toast.success("Payment confirmed", {
      description: `${planLabel} is now active.`,
    });
    setStep("success");
    invalidateCapabilities();
    router.refresh();
    // Give the success tick a beat, then land on the now-unlocked dashboard.
    setTimeout(() => router.replace("/overview"), 900);
  }, [invalidateCapabilities, router, planLabel]);

  async function onStart(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await startSubscriptionCheckout({ planCode, cycle, phone });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't start the payment", { description: result.error });
      return;
    }
    setSession({
      reference: result.reference,
      hpnCode: result.hpnCode,
      checkoutUrl: result.checkoutUrl,
      amountCents: result.amountCents,
      currency: result.currency,
      paymentMethods: result.paymentMethods,
    });
    setStep("pay");
  }

  const checkNow = useCallback(
    async (reference: string): Promise<"succeeded" | "failed" | "pending"> => {
      const res = await syncCheckoutStatus(reference);
      if (res.status === "succeeded") {
        onSucceeded();
        return "succeeded";
      }
      if (res.status === "failed") {
        const reason =
          res.reason === "underpaid"
            ? "The amount received was less than the plan price. Please start again and pay the full amount."
            : "That payment didn't go through. No money was taken. You can try again.";
        toast.error("Payment failed", { description: reason });
        setFailed(reason);
        return "failed";
      }
      return "pending";
    },
    [onSucceeded]
  );

  // Auto-poll while on the pay step.
  const startedAt = useRef(0);
  useEffect(() => {
    if (step !== "pay" || !session || failed) return;
    startedAt.current = Date.now();
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      const outcome = await checkNow(session.reference);
      if (cancelled || outcome !== "pending") return;
      if (Date.now() - startedAt.current > MAX_POLL_MS) return;
      setTimeout(tick, POLL_INTERVAL_MS);
    };
    const t = setTimeout(tick, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [step, session, failed, checkNow]);

  if (step === "success") {
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center">
        <CheckCircle2 className="h-10 w-10 text-primary" />
        <p className="text-lg font-semibold text-foreground">Payment confirmed</p>
        <p className="text-sm text-muted-foreground">
          Activating {planLabel} and unlocking your workspace…
        </p>
        <Loader2 className="mt-1 h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (step === "phone") {
    return (
      <form onSubmit={onStart} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="momo-phone">Mobile Money number</Label>
          <div className="relative">
            <Smartphone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="momo-phone"
              inputMode="tel"
              autoComplete="tel"
              placeholder="0244 123 456"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="pl-9"
              required
            />
          </div>
          <p className="text-xs text-muted-foreground">
            The number you&apos;ll pay with. We&apos;ll show you exactly how to
            complete payment on the next step.
          </p>
        </div>
        <Button type="submit" disabled={pending} className="w-full" size="lg">
          {pending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing checkout…
            </>
          ) : (
            <>
              Continue to payment <ArrowRight />
            </>
          )}
        </Button>
      </form>
    );
  }

  // step === "pay"
  const s = session!;
  const amount = (s.amountCents / 100).toFixed(2);

  if (failed) {
    return (
      <div className="space-y-4">
        <ErrorNote>{failed}</ErrorNote>
        <Button
          onClick={() => {
            setFailed(null);
            setSession(null);
            setStep("phone");
          }}
          className="w-full"
        >
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <HpnCodeCard hpnCode={s.hpnCode} amount={amount} currency={s.currency} />

      {s.paymentMethods.length > 0 ? (
        <div className="space-y-3">
          {s.paymentMethods.map((m) => (
            <MethodCard
              key={`${m.provider}-${m.phoneNumber}`}
              method={m}
              amount={amount}
              hpnCode={s.hpnCode}
            />
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          Send <span className="font-semibold text-foreground">{s.currency} {amount}</span>{" "}
          by Mobile Money and enter{" "}
          <span className="font-mono font-semibold text-foreground">{s.hpnCode}</span>{" "}
          as the payment reference.
        </p>
      )}

      <div className="flex items-center gap-3 rounded-lg border border-primary/20 bg-accent px-4 py-3">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
        <p className="text-sm text-foreground">
          Waiting for your payment… this unlocks automatically the moment it
          clears. Keep this page open.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Button
          onClick={async () => {
            setChecking(true);
            await checkNow(s.reference);
            setChecking(false);
          }}
          disabled={checking}
          className="w-full"
        >
          {checking ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Checking…
            </>
          ) : (
            "I've paid, check now"
          )}
        </Button>
        <Button
          asChild
          variant="outline"
          className="w-full"
        >
          <a href={s.checkoutUrl}>
            <ShieldCheck className="mr-1 h-4 w-4" /> Pay on Harpoon&apos;s secure page
          </a>
        </Button>
      </div>
    </div>
  );
}

function HpnCodeCard({
  hpnCode,
  amount,
  currency,
}: {
  hpnCode: string;
  amount: string;
  currency: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-5 text-center">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">
        Payment reference
      </p>
      <div className="mt-2 flex items-center justify-center gap-2">
        <span className="font-mono text-2xl font-bold tracking-[0.3em] break-all text-foreground sm:text-3xl">
          {hpnCode}
        </span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(hpnCode);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="shrink-0 rounded-md p-2.5 text-muted-foreground hover:bg-muted hover:text-foreground sm:p-1.5"
          aria-label="Copy reference code"
        >
          {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        Amount to pay:{" "}
        <span className="font-semibold text-foreground">
          {currency} {amount}
        </span>
      </p>
    </div>
  );
}

function MethodCard({
  method,
  amount,
  hpnCode,
}: {
  method: PaymentMethodInfo;
  amount: string;
  hpnCode: string;
}) {
  const fill = (step: string) =>
    step
      .replaceAll("{phone}", method.phoneNumber)
      .replaceAll("{amount}", amount)
      .replaceAll("{hpn_code}", hpnCode);

  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{method.providerName}</p>
        {method.shortCode ? (
          <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            {method.shortCode}
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Pay to{" "}
        <span className="font-semibold text-foreground">{method.phoneNumber}</span>
        {method.accountName ? ` (${method.accountName})` : ""}
      </p>
      {method.instructions.length > 0 ? (
        <ol className="mt-3 space-y-1.5 text-sm text-muted-foreground">
          {method.instructions.map((stepText, i) => (
            <li key={i} className="flex gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-foreground">
                {i + 1}
              </span>
              <span>{fill(stepText)}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-danger-subtle px-3 py-2 text-sm text-destructive">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}
