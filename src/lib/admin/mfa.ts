import "server-only";
import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Admin MFA primitives.
 *
 * Two responsibilities:
 *   1. Recovery code generation + hashing for storage.
 *   2. Shared constants for the 4-hour MFA freshness window enforced by
 *      the admin layout (`requireAdminMFA`).
 *
 * Why our own hashing rather than bcrypt/argon2?
 *   Recovery codes are random 64-bit secrets, not user-chosen passwords.
 *   HMAC-SHA256 with a per-deployment pepper is cryptographically
 *   adequate (preimage-resistant; codes have ~10^14 keyspace), much
 *   faster, and avoids pulling a native bcrypt dependency.
 */

// 4 hours. Past this, the admin layout sends the user back through TOTP
// verification even if their Supabase session is still alive.
export const MFA_FRESHNESS_MS = 4 * 60 * 60 * 1000;

// 10 codes per admin. Standard convention (matches GitHub, Stripe).
export const RECOVERY_CODE_COUNT = 10;

// Code shape: XXXX-XXXX-XXXX (12 base32-ish chars + 2 hyphens = 14 chars).
// 60 bits of entropy. Plenty for a single-use code.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I/O/0/1 to avoid OCR/print confusion
const CODE_GROUP_LEN = 4;
const CODE_GROUPS = 3;

function generateOne(): string {
  const bytes = randomBytes(CODE_GROUP_LEN * CODE_GROUPS);
  const chars: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    chars.push(CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]);
  }
  // Insert hyphens.
  const groups: string[] = [];
  for (let g = 0; g < CODE_GROUPS; g++) {
    groups.push(chars.slice(g * CODE_GROUP_LEN, (g + 1) * CODE_GROUP_LEN).join(""));
  }
  return groups.join("-");
}

/**
 * Generate a fresh batch of plaintext recovery codes. Caller is
 * responsible for displaying these to the user EXACTLY ONCE and then
 * discarding them — they're never re-derivable from the stored hash.
 */
export function generateRecoveryCodes(
  count: number = RECOVERY_CODE_COUNT
): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    codes.add(generateOne());
  }
  return Array.from(codes);
}

/**
 * Server-side pepper used as the HMAC key. Stored in env so the same
 * deployment always produces the same hash for a given code. Rotating
 * the pepper invalidates every outstanding recovery code (and admins
 * are forced to re-enrol) — which is the right behaviour after a
 * suspected compromise.
 *
 * In dev we fall back to a project-stable string so the dev workflow
 * survives without setting another env var, but production should
 * always set ADMIN_RECOVERY_CODE_PEPPER.
 */
function getPepper(): string {
  const pepper = process.env.ADMIN_RECOVERY_CODE_PEPPER;
  if (pepper && pepper.length >= 16) return pepper;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "ADMIN_RECOVERY_CODE_PEPPER is required in production (≥16 chars)."
    );
  }
  return "storepilot-dev-recovery-pepper-do-not-use-in-prod";
}

/**
 * Hash a plaintext recovery code. Used both at issue-time (store in DB)
 * and at consume-time (compare against stored hashes).
 *
 * Normalises the input: uppercase, strip whitespace and hyphens. So a
 * user typing "abcd efgh ijkl" still matches the stored hash of
 * "ABCD-EFGH-IJKL".
 */
export function hashRecoveryCode(plaintext: string): string {
  const normalised = plaintext.replace(/[\s-]/g, "").toUpperCase();
  return createHmac("sha256", getPepper()).update(normalised).digest("hex");
}

/**
 * Constant-time comparison of two hashes. Used inside the recovery-code
 * consume path to defeat timing side-channels.
 */
export function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
