"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Delete, Loader2, Lock, LogOut, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { verifyCashierPinAction } from "@/lib/pos/actions";
import { openShiftAction } from "@/lib/shifts/actions";
import {
  PIN_MAX_ATTEMPTS,
  usePosSessionStore,
} from "@/stores/pos-session-store";
import { useAuthStore } from "@/stores/auth-store";
import { signOutAction } from "@/lib/auth/actions";
import { clearAllTerminalState } from "@/lib/pos/terminal-persistence";

/**
 * Full-screen numeric PIN entry for the POS terminal.
 *
 * Shown whenever there is no active cashier in the POS session store.
 * Takes taps or the PC keyboard. Auto-submits the moment the 4th digit is
 * entered. On success, sets the
 * active cashier and the parent terminal renders the cart.
 *
 * After PIN_MAX_ATTEMPTS wrong PINs in a row, the keypad locks for several
 * minutes. The device owner can sign out via the corner button to fall
 * back to email + password.
 */
export function CashierPinpad() {
  const [digits, setDigits] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Local "now" tick — only re-renders when the interval fires, never
  // through a selector. Derived isLocked/lockoutMs below use this + the
  // raw lockedUntil timestamp from the store.
  const [now, setNow] = useState(() => Date.now());

  const setActive = usePosSessionStore((s) => s.setActiveCashier);
  const recordFailure = usePosSessionStore((s) => s.recordFailure);
  const resetFailures = usePosSessionStore((s) => s.resetFailures);
  const lockedUntil = usePosSessionStore((s) => s.lockedUntil);
  const failedAttempts = usePosSessionStore((s) => s.failedAttempts);
  const organisation = useAuthStore((s) => s.organisation);
  const branch = useAuthStore((s) => s.currentBranch);

  const isLocked = lockedUntil !== null && now < lockedUntil;
  const lockoutMs = lockedUntil !== null ? Math.max(0, lockedUntil - now) : 0;

  // Tick once per second only while a lockout is active.
  useEffect(() => {
    if (lockedUntil === null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [lockedUntil]);

  // When the lockout window naturally elapses, reset the failure counter
  // so the keypad becomes usable again without the user reloading.
  useEffect(() => {
    if (lockedUntil !== null && now >= lockedUntil) {
      resetFailures();
    }
  }, [lockedUntil, now, resetFailures]);

  function pressDigit(d: string) {
    if (isPending || isLocked) return;
    setError(null);
    setDigits((cur) => {
      // Already full and submitting: a fast typist's fifth key must not
      // schedule a second submit of the same PIN.
      if (cur.length >= 4) return cur;
      const next = cur + d;
      if (next.length === 4) {
        // Defer submit so the 4th dot renders before the request fires.
        setTimeout(() => submit(next), 80);
      }
      return next;
    });
  }

  function pressDelete() {
    if (isPending || isLocked) return;
    setError(null);
    setDigits((cur) => cur.slice(0, -1));
  }

  function pressClear() {
    if (isPending || isLocked) return;
    setError(null);
    setDigits("");
  }

  function submit(pin: string) {
    startTransition(async () => {
      const result = await verifyCashierPinAction(pin);
      if (!result.ok) {
        recordFailure();
        setError(result.error);
        setDigits("");
        return;
      }
      setActive({
        user_id: result.user_id,
        first_name: result.first_name,
        last_name: result.last_name,
        role: result.role,
        branch_id: result.branch_id,
      });
      // Fire-and-forget shift opener. If a shift is already open it just
      // returns the existing one — the cashier never waits for it.
      void openShiftAction(result.user_id, result.branch_id);
      // No need to clear digits — the parent unmounts this component once
      // activeCashier is set.
    });
  }

  // The physical keyboard drives the same keypad: digits (top row or
  // number pad), Backspace to delete, Escape or Delete to clear. Read
  // through a ref so the one window listener always calls this render's
  // handlers, with the current lock and pending state.
  const keyHandlers = useRef({ pressDigit, pressDelete, pressClear });
  useEffect(() => {
    keyHandlers.current = { pressDigit, pressDelete, pressClear };
  });
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const h = keyHandlers.current;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        h.pressDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        h.pressDelete();
      } else if (e.key === "Escape" || e.key === "Delete") {
        h.pressClear();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const lockoutSeconds = Math.ceil(lockoutMs / 1000);

  return (
    // Scrolls rather than clips on short screens (small phones, landscape):
    // items-center on a fixed-height box would cut off the top of the pad.
    <div className="flex h-full w-full overflow-y-auto bg-background px-4 py-6">
      <div className="m-auto w-full max-w-xs space-y-5 sm:max-w-sm sm:space-y-6">
        {/* Header */}
        <div className="text-center space-y-1">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent text-brand-text">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="type-title text-foreground">
            Enter your PIN
          </h1>
          <p className="text-sm text-muted-foreground">
            {organisation?.name ?? "POS terminal"}
            {branch?.name ? ` · ${branch.name}` : ""}
          </p>
        </div>

        {/* PIN dots */}
        <div className="flex justify-center gap-3" aria-label="PIN entry">
          {[0, 1, 2, 3].map((i) => {
            const filled = i < digits.length;
            const errored = !!error && i === 0;
            return (
              <div
                key={i}
                className={`h-4 w-4 rounded-full border-2 transition-colors ${
                  errored
                    ? "border-destructive bg-destructive"
                    : filled
                    ? "border-primary bg-primary"
                    : "border-muted-foreground/30 bg-transparent"
                }`}
              />
            );
          })}
        </div>

        {/* Error / lockout / pending */}
        <div className="min-h-6 text-center text-sm">
          {isPending ? (
            <span className="inline-flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Checking…
            </span>
          ) : isLocked ? (
            <span className="inline-flex items-center gap-2 text-destructive font-medium">
              <ShieldAlert className="h-4 w-4" />
              Too many attempts. Try again in {Math.floor(lockoutSeconds / 60)}:
              {String(lockoutSeconds % 60).padStart(2, "0")}
            </span>
          ) : error ? (
            <span className="text-destructive">
              {error}
              {failedAttempts > 0 && failedAttempts < PIN_MAX_ATTEMPTS && (
                <> ({PIN_MAX_ATTEMPTS - failedAttempts} attempts remaining)</>
              )}
            </span>
          ) : (
            <span className="text-muted-foreground">&nbsp;</span>
          )}
        </div>

        {/* Number pad */}
        <div className="grid grid-cols-3 gap-3">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <PinpadButton key={d} onClick={() => pressDigit(d)} disabled={isLocked || isPending}>
              {d}
            </PinpadButton>
          ))}
          <PinpadButton onClick={pressClear} disabled={isLocked || isPending}>
            <span className="text-xs uppercase tracking-wider">Clear</span>
          </PinpadButton>
          <PinpadButton onClick={() => pressDigit("0")} disabled={isLocked || isPending}>
            0
          </PinpadButton>
          <PinpadButton onClick={pressDelete} disabled={isLocked || isPending}>
            <Delete className="h-5 w-5" />
          </PinpadButton>
        </div>

        {/* Sign out — fall back to email/password */}
        <form action={signOutAction} onSubmit={() => clearAllTerminalState()}>
          <Button
            type="submit"
            variant="ghost"
            className="w-full text-muted-foreground"
            size="sm"
          >
            <LogOut className="mr-2 h-3.5 w-3.5" />
            Sign out of device
          </Button>
        </form>
      </div>
    </div>
  );
}

function PinpadButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-14 items-center sm:h-16 justify-center rounded-lg border border-border bg-card text-2xl font-semibold text-foreground transition-all hover:border-primary/50 hover:bg-accent active:scale-95 disabled:opacity-40 disabled:active:scale-100"
    >
      {children}
    </button>
  );
}
