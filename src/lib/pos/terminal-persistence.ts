/**
 * The till's working state, kept on the device so an interruption costs
 * nothing.
 * ─────────────────────────────────────────────────────────────────────────────
 * Phones unload background tabs to save memory, so "switched to WhatsApp and
 * came back" is, to the page, a full reload. The active cashier and the cart
 * used to live only in memory, so every such reload meant a PIN and an empty
 * cart. This module keeps both, under a deliberate session policy.
 *
 * WHAT IS STORED (localStorage, so it survives closing the tab)
 *   - Which cashier is punched in on this device, and when they last did
 *     anything. Names and role only — never a PIN, token or password.
 *   - Each cashier's in-progress cart: lines, quantities, negotiated prices,
 *     the attached customer, loyalty redemption, and the sale's offline_id.
 *   - A marker while a sale is being submitted, so a reload mid-checkout can
 *     tell whether that sale went through (see `inflight`).
 *   All keys carry the signed-in device account's id; state written under
 *   another account is never read back, and signing out wipes it all.
 *
 * SESSION POLICY
 *   - Switching apps, locking the phone, refreshing, or closing and reopening
 *     the tab keeps the cashier signed in and the cart intact.
 *   - IDLE_LOCK_MS of no activity locks the till back to the PIN pad — a
 *     shared till left unattended shouldn't stay open to the next person.
 *     Locking keeps the cart; the same cashier's PIN brings it back.
 *   - MAX_SESSION_MS after the PIN was entered, the PIN is asked for again
 *     however active the till has been (a shift's length).
 *   - The server holds the authoritative record of who is punched in
 *     (pos_device_sessions); on reload the till asks it, and only falls back
 *     to this stored copy when the device is offline.
 *   - Carts untouched for CART_TTL_MS are discarded.
 */

import type { ActiveCashier } from "@/stores/pos-session-store";
import type { CartSnapshot } from "@/stores/cart-store";

export const IDLE_LOCK_MS = 30 * 60 * 1000; // 30 minutes
export const MAX_SESSION_MS = 12 * 60 * 60 * 1000; // 12 hours
export const CART_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const PREFIX = "sp:pos:";
const SESSION_KEY = `${PREFIX}session:v1`;
const INFLIGHT_KEY = `${PREFIX}inflight:v1`;
const cartKey = (deviceUserId: string, cashierId: string) =>
  `${PREFIX}cart:v1:${deviceUserId}:${cashierId}`;

export type StoredSession = {
  deviceUserId: string;
  cashier: ActiveCashier;
  /** When the PIN was entered. */
  pinnedAt: number;
  /** Last tap, key press or sale. */
  lastActiveAt: number;
};

type StoredCart = { savedAt: number; cart: CartSnapshot };

export type Inflight = { offlineId: string; cashierId: string; at: number };

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked (private mode): the till still works, it
    // just can't resume after a reload.
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/* ── Session ─────────────────────────────────────────────────────────── */

export function readSession(): StoredSession | null {
  return read<StoredSession>(SESSION_KEY);
}

export function writeSession(session: StoredSession): void {
  write(SESSION_KEY, session);
}

export function clearSession(): void {
  remove(SESSION_KEY);
}

/** Why a stored session can't be resumed, or null if it can. */
export function sessionExpiry(
  session: StoredSession,
  now = Date.now()
): "idle" | "max_age" | null {
  if (now - session.pinnedAt > MAX_SESSION_MS) return "max_age";
  if (now - session.lastActiveAt > IDLE_LOCK_MS) return "idle";
  return null;
}

/** Record activity, at most every few seconds' worth of writes. */
let lastTouch = 0;
export function touchSession(force = false): void {
  const now = Date.now();
  if (!force && now - lastTouch < 15_000) return;
  lastTouch = now;
  const s = readSession();
  if (s) writeSession({ ...s, lastActiveAt: now });
}

/* ── Carts (one per cashier, per device account) ─────────────────────── */

export function readCart(deviceUserId: string, cashierId: string): CartSnapshot | null {
  const stored = read<StoredCart>(cartKey(deviceUserId, cashierId));
  if (!stored) return null;
  if (Date.now() - stored.savedAt > CART_TTL_MS) {
    remove(cartKey(deviceUserId, cashierId));
    return null;
  }
  return stored.cart;
}

export function writeCart(
  deviceUserId: string,
  cashierId: string,
  cart: CartSnapshot
): void {
  // An empty cart is "nothing to resume" — drop the key rather than keep it.
  if (cart.items.length === 0 && !cart.customer_id && cart.loyalty_points_redeemed === 0) {
    remove(cartKey(deviceUserId, cashierId));
    return;
  }
  write(cartKey(deviceUserId, cashierId), { savedAt: Date.now(), cart });
}

/* ── Sale in flight ──────────────────────────────────────────────────── */

export function readInflight(): Inflight | null {
  return read<Inflight>(INFLIGHT_KEY);
}

export function writeInflight(value: Inflight): void {
  write(INFLIGHT_KEY, value);
}

export function clearInflight(): void {
  remove(INFLIGHT_KEY);
}

/* ── Sign-out ────────────────────────────────────────────────────────── */

/** Wipe every piece of till state on this device. Call on sign-out. */
export function clearAllTerminalState(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}
