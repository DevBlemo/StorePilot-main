import { create } from "zustand";

/**
 * POS terminal "active cashier" session.
 *
 * Distinct from the auth session (Supabase JWT, lives in cookies/localStorage).
 * The auth session is the *device owner* — the Manager/Owner who unlocked
 * the tablet that morning with email + password. This store tracks which
 * cashier is currently working the till on top of that device session.
 *
 * Cashiers swap themselves in/out via PIN through the on-screen keypad —
 * no need to type a password every time the next person takes over.
 *
 * Lockout: after MAX_ATTEMPTS wrong PINs in a row, the keypad is locked
 * for LOCKOUT_MS. The device owner can still sign out and back in to
 * recover (their email + password resets the session entirely).
 *
 * In memory here; continuity across reloads, app switches and closed tabs
 * is handled by hooks/use-terminal-continuity.ts, which re-confirms the
 * cashier with the server (pos_device_sessions) on load and applies the
 * idle-lock / 12-hour policy in lib/pos/terminal-persistence.ts.
 */

export interface ActiveCashier {
  user_id: string;
  first_name: string;
  last_name: string;
  role: string;
  branch_id: string | null;
}

export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes

interface PosSessionState {
  activeCashier: ActiveCashier | null;
  failedAttempts: number;
  /** Wall-clock timestamp (ms) when the current lockout ends, or null. */
  lockedUntil: number | null;

  setActiveCashier: (cashier: ActiveCashier) => void;
  clearActiveCashier: () => void;
  recordFailure: () => void;
  resetFailures: () => void;
}

// IMPORTANT: derive `isLocked` and `msRemaining` in the component using
// `lockedUntil` + a setInterval-driven local `now` state. NEVER compute
// time-dependent values in a Zustand selector — every render would see a
// "different" value and re-render forever. NEVER call `set()` from a
// selector either; that would also infinite-loop.

export const usePosSessionStore = create<PosSessionState>((set, get) => ({
  activeCashier: null,
  failedAttempts: 0,
  lockedUntil: null,

  setActiveCashier: (cashier) =>
    set({ activeCashier: cashier, failedAttempts: 0, lockedUntil: null }),

  clearActiveCashier: () =>
    set({ activeCashier: null }),

  recordFailure: () => {
    const next = get().failedAttempts + 1;
    if (next >= PIN_MAX_ATTEMPTS) {
      set({ failedAttempts: next, lockedUntil: Date.now() + PIN_LOCKOUT_MS });
    } else {
      set({ failedAttempts: next });
    }
  },

  resetFailures: () =>
    set({ failedAttempts: 0, lockedUntil: null }),
}));
