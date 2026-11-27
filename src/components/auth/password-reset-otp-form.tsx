"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  verifyPasswordResetOtp,
  resendPasswordResetOtp,
  type AuthActionResult,
} from "@/lib/auth/password-reset";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/toast";

const CODE_LENGTH = 6;
const RESEND_THROTTLE_SEC = 60;

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending || disabled}>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      Verify code
    </Button>
  );
}

export function PasswordResetOtpForm({
  maskedEmail,
  senderAddress,
}: {
  maskedEmail: string;
  /**
   * The address codes are sent from — surfaced in the spam-folder hint so
   * users can search Gmail by sender, and whitelist us for future sends.
   */
  senderAddress: string;
}) {
  const router = useRouter();
  const [digits, setDigits] = useState<string[]>(Array(CODE_LENGTH).fill(""));
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const [resendState, setResendState] = useState<{
    pending: boolean;
    cooldown: number;
  }>({ pending: false, cooldown: 0 });
  const [isPending, startTransition] = useTransition();

  const [state, formAction] = useActionState<AuthActionResult | null, FormData>(
    verifyPasswordResetOtp,
    null
  );

  // Tick down the resend cooldown
  useEffect(() => {
    if (resendState.cooldown <= 0) return;
    const t = setTimeout(
      () =>
        setResendState((s) => ({
          ...s,
          cooldown: Math.max(0, s.cooldown - 1),
        })),
      1000
    );
    return () => clearTimeout(t);
  }, [resendState.cooldown]);

  // Hop forward on successful verify.
  useEffect(() => {
    if (state?.ok) router.push("/forgot-password/reset");
  }, [state, router]);

  // After a failed verify, clear the boxes and focus the first. setState
  // here is intentional — we're resyncing to the new server outcome, not
  // creating a feedback loop, so we silence the cascading-render lint.
  useEffect(() => {
    if (state && !state.ok) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDigits(Array(CODE_LENGTH).fill(""));
      inputsRef.current[0]?.focus();
    }
  }, [state]);

  function handleChange(idx: number, value: string) {
    if (!/^\d?$/.test(value)) return;
    const next = [...digits];
    next[idx] = value;
    setDigits(next);
    if (value && idx < CODE_LENGTH - 1) {
      inputsRef.current[idx + 1]?.focus();
    }
  }

  function handleKeyDown(idx: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digits[idx] && idx > 0) {
      inputsRef.current[idx - 1]?.focus();
      const next = [...digits];
      next[idx - 1] = "";
      setDigits(next);
    } else if (e.key === "ArrowLeft" && idx > 0) {
      inputsRef.current[idx - 1]?.focus();
    } else if (e.key === "ArrowRight" && idx < CODE_LENGTH - 1) {
      inputsRef.current[idx + 1]?.focus();
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, CODE_LENGTH);
    if (!text) return;
    e.preventDefault();
    const next = Array(CODE_LENGTH).fill("");
    for (let i = 0; i < text.length; i++) next[i] = text[i];
    setDigits(next);
    inputsRef.current[Math.min(text.length, CODE_LENGTH - 1)]?.focus();
  }

  function handleResend() {
    if (resendState.pending || resendState.cooldown > 0) return;
    setResendState({ pending: true, cooldown: 0 });
    startTransition(async () => {
      const res = await resendPasswordResetOtp();
      if (res.ok) {
        toast.success("New code sent", {
          description: "Check your inbox for the latest code.",
        });
        setResendState({
          pending: false,
          cooldown: RESEND_THROTTLE_SEC,
        });
        setDigits(Array(CODE_LENGTH).fill(""));
        inputsRef.current[0]?.focus();
      } else {
        // If the server returned "Please wait Ns" extract the seconds
        // and start a cooldown so the button visibly counts down.
        const match = /wait (\d+)s/.exec(res.error);
        const cooldown = match ? parseInt(match[1], 10) : 0;
        toast.error("Couldn't resend the code", { description: res.error });
        setResendState({
          pending: false,
          cooldown,
        });
      }
    });
  }

  const code = digits.join("");
  const ready = code.length === CODE_LENGTH;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          We sent a 6-digit code to <strong className="break-all">{maskedEmail}</strong>. It expires
          in 10 minutes.
        </p>
        <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <p>
            Don&apos;t see it within a minute? <strong>Check your spam folder.</strong>
          </p>
          <p className="mt-1">
            Codes come from <span className="font-mono text-foreground break-all">{senderAddress}</span>
            . Add that address to your contacts so future emails land in
            your inbox.
          </p>
        </div>
      </div>

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="code" value={code} />

        {state && !state.ok && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{state.error}</span>
          </div>
        )}

        <div className="flex justify-between gap-2">
          {digits.map((digit, idx) => (
            <input
              key={idx}
              ref={(el) => {
                inputsRef.current[idx] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={idx === 0 ? "one-time-code" : "off"}
              maxLength={1}
              value={digit}
              onChange={(e) => handleChange(idx, e.target.value)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              onPaste={handlePaste}
              className={cn(
                "h-12 min-w-0 flex-1 rounded-md border bg-background text-center text-xl font-semibold sm:h-14 sm:w-12 sm:flex-none sm:text-2xl",
                "focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-1",
                state && !state.ok
                  ? "border-destructive/50"
                  : "border-input"
              )}
              aria-label={`Digit ${idx + 1}`}
            />
          ))}
        </div>

        <SubmitButton disabled={!ready} />
      </form>

      <div className="space-y-2 text-center text-sm">
        <div>
          <span className="text-muted-foreground">Didn&apos;t get it? </span>
          <button
            type="button"
            onClick={handleResend}
            disabled={
              resendState.pending || resendState.cooldown > 0 || isPending
            }
            className="font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
          >
            {resendState.pending
              ? "Sending…"
              : resendState.cooldown > 0
              ? `Resend in ${resendState.cooldown}s`
              : "Resend code"}
          </button>
        </div>
      </div>
    </div>
  );
}
