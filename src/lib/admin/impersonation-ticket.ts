import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * HMAC-signed one-time tickets that live in an impersonation URL instead
 * of a raw Supabase magic-link token.
 *
 * Problem this solves:
 *   Chrome address-bar preview / Safe Browsing scanners / corporate email
 *   inspectors proactively fetch URLs. Supabase's `/auth/v1/verify?token=...`
 *   consumes single-use tokens on ANY GET, so the token often dies before
 *   the admin's actual click lands. Result: "One-time token not found" on
 *   every impersonation attempt — reliably reproduced against our project.
 *
 * How our ticket avoids that:
 *   * The ticket is opaque to Supabase — GETting `/impersonate/[ticket]`
 *     just renders an HTML interstitial, no auth mutation happens.
 *   * Only an explicit POST from the interstitial's "Start" button calls
 *     `consumeImpersonationTicketAction`, which THEN generates + verifies
 *     the Supabase magic link server-side (no browser exposure).
 *   * Chrome / scanners follow GETs, not POSTs. The Supabase token never
 *     touches the network until the human actually clicks the button.
 *
 * Signing key: derived from SUPABASE_SERVICE_ROLE_KEY via SHA-256 with a
 * fixed namespace — leaking the derived key doesn't leak the parent, and
 * we don't need to introduce a new env var.
 */

const TICKET_TTL_MS = 5 * 60 * 1000; // 5 min from creation

function getSigningKey(): Buffer {
  const src = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!src) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY missing. Impersonation ticket signing needs it."
    );
  }
  return createHash("sha256")
    .update(`sp:impersonation-ticket-v1:${src}`)
    .digest();
}

function toBase64Url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(s: string): Buffer {
  const pad = s.length % 4 === 0 ? 0 : 4 - (s.length % 4);
  return Buffer.from(
    s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(pad),
    "base64"
  );
}

export function signImpersonationTicket(sessionId: string): string {
  const payload = JSON.stringify({
    s: sessionId,
    e: Date.now() + TICKET_TTL_MS,
  });
  const payloadBuf = Buffer.from(payload, "utf8");
  const signature = createHmac("sha256", getSigningKey())
    .update(payloadBuf)
    .digest();
  return `${toBase64Url(payloadBuf)}.${toBase64Url(signature)}`;
}

export type TicketVerifyResult =
  | { ok: true; sessionId: string }
  | { ok: false; reason: "malformed" | "signature-mismatch" | "expired" };

export function verifyImpersonationTicket(ticket: string): TicketVerifyResult {
  const parts = ticket.split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  const [payloadPart, sigPart] = parts;

  let payloadBuf: Buffer;
  let sigBuf: Buffer;
  try {
    payloadBuf = fromBase64Url(payloadPart);
    sigBuf = fromBase64Url(sigPart);
  } catch {
    return { ok: false, reason: "malformed" };
  }

  const expected = createHmac("sha256", getSigningKey())
    .update(payloadBuf)
    .digest();

  if (
    expected.length !== sigBuf.length ||
    !timingSafeEqual(expected, sigBuf)
  ) {
    return { ok: false, reason: "signature-mismatch" };
  }

  let payload: { s?: unknown; e?: unknown };
  try {
    payload = JSON.parse(payloadBuf.toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }

  if (typeof payload.s !== "string" || typeof payload.e !== "number") {
    return { ok: false, reason: "malformed" };
  }
  if (Date.now() > payload.e) {
    return { ok: false, reason: "expired" };
  }

  return { ok: true, sessionId: payload.s };
}
