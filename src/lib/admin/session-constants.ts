/**
 * Shared constants for support + impersonation sessions.
 *
 * Lives in a neutral module (no `server-only`, no `use server`) so both
 * server helpers AND client form components can import the same source
 * of truth for default / min / max durations.
 *
 * Server-only logic lives in `support-sessions.ts` + `impersonation.ts`.
 * Server actions live in `*-actions.ts` files with the `"use server"`
 * directive. Neither can re-export plain constants cleanly to the
 * client, hence this file.
 */

// ─── Support sessions (read-side PII gate) ──────────────────────────────────

export const SUPPORT_SESSION_DEFAULT_MINUTES = 60;
export const SUPPORT_SESSION_MAX_MINUTES = 480;
export const SUPPORT_SESSION_MIN_MINUTES = 5;

// ─── Impersonation sessions ─────────────────────────────────────────────────

export const IMPERSONATION_DEFAULT_MINUTES = 30;
export const IMPERSONATION_MIN_MINUTES = 5;
export const IMPERSONATION_MAX_MINUTES = 120;
