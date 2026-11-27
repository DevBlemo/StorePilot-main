"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuthStore } from "@/stores/auth-store";
import { usePosSessionStore } from "@/stores/pos-session-store";
import { cartSnapshot, useCartStore } from "@/stores/cart-store";
import {
  clearActiveCashierAction,
  findOrderByOfflineIdAction,
  restoreActiveCashierAction,
} from "@/lib/pos/actions";
import {
  IDLE_LOCK_MS,
  clearInflight,
  clearSession,
  readCart,
  readInflight,
  readSession,
  sessionExpiry,
  touchSession,
  writeCart,
  writeInflight,
  writeSession,
} from "@/lib/pos/terminal-persistence";
import { toast } from "@/lib/toast";

/**
 * Whose cart is in memory right now. Module-level, not a ref: it must survive
 * the terminal unmounting for a moment (opening Transactions and coming back)
 * — otherwise the cart would be reloaded from storage on every return — yet
 * reset on a real page load, which is exactly a module's lifetime.
 */
const cartOwner: { id: string | null } = { id: null };

/**
 * Keeps the till a continuous workspace across app switches, reloads and
 * closed tabs. See lib/pos/terminal-persistence.ts for what is stored and
 * the session policy; this hook wires it to the terminal.
 *
 *   - On load with nobody punched in, resumes the stored cashier — confirmed
 *     with the server first, from the stored copy only when offline.
 *   - Whenever a cashier is punched in (resumed or by PIN), brings back that
 *     cashier's own cart; each cashier's cart is saved separately.
 *   - Saves the cart as it changes, and records activity.
 *   - Locks back to the PIN pad after IDLE_LOCK_MS untouched. The cart stays.
 *   - If a reload interrupted a checkout, checks whether that sale reached
 *     the server and clears the cart if it did — so it is never charged twice.
 */
export function useTerminalContinuity() {
  const deviceUserId = useAuthStore((s) => s.user?.id ?? null);
  const activeCashier = usePosSessionStore((s) => s.activeCashier);
  const setActiveCashier = usePosSessionStore((s) => s.setActiveCashier);
  const clearActiveCashier = usePosSessionStore((s) => s.clearActiveCashier);

  // True until the first resume attempt finishes — the terminal shows a
  // spinner instead of flashing the PIN pad at a cashier about to be resumed.
  // Starts true on the server and the first client render alike (storage
  // can't be read on the server, and the two renders must match); settled
  // once the browser has looked at what's stored.
  const [restoring, setRestoring] = useState(true);

  const cashierId = activeCashier?.user_id ?? null;

  /* ── 1. Resume after a reload ───────────────────────────────────────── */
  useEffect(() => {
    // Settled after this tick rather than synchronously inside the effect.
    const done = () => queueMicrotask(() => setRestoring(false));
    if (usePosSessionStore.getState().activeCashier) return done();
    const stored = readSession();
    if (!stored) return done();
    const expired = sessionExpiry(stored);
    if (expired) {
      clearSession();
      void clearActiveCashierAction();
      toast.info("Enter your PIN to continue", {
        description:
          expired === "idle"
            ? "The till locked after 30 minutes without activity. Your cart is saved."
            : "Your sign-in is over 12 hours old. Your cart is saved.",
      });
      return done();
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await restoreActiveCashierAction(stored.cashier.user_id);
        if (cancelled) return;
        if (res.ok && res.cashier && res.device_user_id === stored.deviceUserId) {
          setActiveCashier(res.cashier);
        } else {
          clearSession();
        }
      } catch {
        // Server unreachable. Offline is when resuming matters most (a PIN
        // can't be checked without the network either), so trust the stored
        // session — it's within the idle and age limits checked above.
        if (!cancelled && typeof navigator !== "undefined" && !navigator.onLine) {
          setActiveCashier(stored.cashier);
        }
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── 2. A cashier is in: record the session, bring back their cart ───── */
  useEffect(() => {
    if (!cashierId || !deviceUserId || !activeCashier) return;

    const stored = readSession();
    const now = Date.now();
    writeSession({
      deviceUserId,
      cashier: activeCashier,
      // Resumed: keep the original PIN time so the 12-hour limit holds.
      pinnedAt:
        stored && stored.cashier.user_id === cashierId && stored.deviceUserId === deviceUserId
          ? stored.pinnedAt
          : now,
      lastActiveAt: now,
    });

    if (cartOwner.id === cashierId) return; // already their cart
    const snapshot = readCart(deviceUserId, cashierId);
    const cart = useCartStore.getState();
    if (snapshot) cart.hydrate(snapshot);
    else if (cartOwner.id !== null || cart.items.length > 0) cart.clearCart();
    cartOwner.id = cashierId;

    if (snapshot && snapshot.items.length > 0) {
      const inflight = readInflight();
      if (inflight && inflight.cashierId === cashierId) {
        void reconcileInflight(cashierId);
      } else {
        const n = snapshot.items.reduce((sum, i) => sum + i.quantity, 0);
        toast.info("Picked up where you left off", {
          description: `${n} item${n === 1 ? "" : "s"} back in the cart.`,
        });
      }
    }
  }, [cashierId, deviceUserId, activeCashier]);

  /* ── 3. Save the cart as it changes ─────────────────────────────────── */
  useEffect(() => {
    if (!deviceUserId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const save = () => {
      const owner = cartOwner.id;
      if (owner) writeCart(deviceUserId, owner, cartSnapshot(useCartStore.getState()));
    };
    const unsubscribe = useCartStore.subscribe(() => {
      touchSession();
      if (timer) clearTimeout(timer);
      timer = setTimeout(save, 250);
    });
    // Flush immediately when the page is being hidden or unloaded — the
    // moment a phone may discard it.
    const flush = () => {
      if (timer) clearTimeout(timer);
      save();
      touchSession(true);
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
      save();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, [deviceUserId]);

  /* ── 4. Lock after inactivity ───────────────────────────────────────── */
  const lock = useCallback(() => {
    const owner = cartOwner.id;
    if (owner && deviceUserId) {
      writeCart(deviceUserId, owner, cartSnapshot(useCartStore.getState()));
    }
    clearSession();
    clearActiveCashier();
    void clearActiveCashierAction();
    toast.info("Till locked", {
      description: "No activity for 30 minutes. Enter your PIN — your cart is saved.",
    });
  }, [deviceUserId, clearActiveCashier]);

  useEffect(() => {
    if (!cashierId) return;
    const onActivity = () => touchSession();
    const checkIdle = () => {
      const s = readSession();
      if (s && Date.now() - s.lastActiveAt > IDLE_LOCK_MS) lock();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") checkIdle();
    };
    window.addEventListener("pointerdown", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity);
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") checkIdle();
    }, 60_000);
    return () => {
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
    };
  }, [cashierId, lock]);

  /* ── 5. Checkout bookkeeping ────────────────────────────────────────── */
  const beginCheckout = useCallback(() => {
    if (!cashierId) return;
    writeInflight({
      offlineId: useCartStore.getState().offline_id,
      cashierId,
      at: Date.now(),
    });
  }, [cashierId]);

  const endCheckout = useCallback(() => clearInflight(), []);

  return {
    /** Still checking for a session to resume — don't show the PIN pad yet. */
    restoring,
    lock,
    beginCheckout,
    endCheckout,
    /** Before "Switch cashier": the next cashier gets their own cart. */
    releaseCashier: () => {
      clearSession();
    },
  };
}

/**
 * A reload landed in the middle of a checkout. If that sale reached the
 * server (or the offline queue), the restored cart is the sale just made —
 * clear it rather than let it be charged again.
 */
async function reconcileInflight(cashierId: string) {
  const inflight = readInflight();
  if (!inflight || inflight.cashierId !== cashierId) return;
  const cart = useCartStore.getState();
  if (cart.offline_id !== inflight.offlineId) {
    clearInflight();
    return;
  }

  let recorded: string | null = null;
  try {
    const res = await findOrderByOfflineIdAction(inflight.offlineId);
    if (res.ok) recorded = res.order_id;
  } catch {
    // Offline: the sale may be waiting in the device's sync queue.
    try {
      const { db } = await import("@/lib/offline/db");
      const queued = await db.orders.where("offline_id").equals(inflight.offlineId).first();
      if (queued) recorded = queued.id;
    } catch {
      /* unknown — keep the cart; the server's offline_id check prevents a double charge */
    }
  }

  clearInflight();
  if (recorded) {
    useCartStore.getState().clearCart();
    toast.success("Your last sale went through", {
      description: `#${inflight.offlineId.slice(0, 8).toUpperCase()} was recorded before the page reloaded.`,
    });
  } else {
    toast.info("Cart restored", {
      description: "The last charge didn't complete, so nothing was taken. Charge again when ready.",
    });
  }
}
