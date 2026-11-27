-- ============================================================================
-- STOREPILOT — Custom 6-digit OTP table for password recovery
-- ─────────────────────────────────────────────────────────────────────────────
-- Replaces the prior Supabase "magic link" reset flow with a 6-digit
-- code emailed via Resend. The whole flow is driven by this table:
--
--   request_otp  → INSERT row (email, code_hash, expires_at)
--                  Cookie sp_pwreset_otp_id holds the row id for the next step.
--   verify_otp   → SELECT by id, compare code_hash, set verified_at
--   resend       → UPDATE same row: new code_hash, expires_at, resend_count++
--   set_password → SELECT verified-but-unconsumed row, admin-update auth.users
--                  password, set consumed_at
--
-- Why hash the code?
-- ───────────────────
-- If the DB is ever leaked, plaintext codes would be usable while their
-- short TTL is still alive. SHA-256(code + record_id) makes that useless:
-- the per-row salt (record id) makes a precomputed rainbow table
-- impossible, and the value is unguessable without the id.
--
-- Lockdown:
-- ─────────
-- RLS enabled, NO policies → all access goes through the service-role
-- client in server actions. authenticated/anon get nothing. The service
-- role bypasses RLS, so server-side logic still works.
-- ============================================================================

CREATE TABLE public.password_reset_otps (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email         text NOT NULL,
  /** SHA-256(code || id) hex — never store the plaintext code. */
  code_hash     text NOT NULL,
  expires_at    timestamptz NOT NULL,
  /** Set when the user types the correct code. Until consumed_at is
      also set, this row authorises the "choose new password" step. */
  verified_at   timestamptz,
  /** Set when the password has been changed. Row is dead after this. */
  consumed_at   timestamptz,
  /** Count of failed verify attempts. Locked when >= 5. */
  attempts      integer NOT NULL DEFAULT 0,
  /** Count of resend OTP requests against this record. Capped at 3. */
  resend_count  integer NOT NULL DEFAULT 0,
  /** Throttles back-to-back resends to ≥ 60s apart. */
  last_sent_at  timestamptz NOT NULL DEFAULT now(),
  /** Best-effort attribution; nullable because forwarded headers can lie. */
  ip_address    inet,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_password_reset_otps_user_id
  ON public.password_reset_otps(user_id);

CREATE INDEX idx_password_reset_otps_expires_at
  ON public.password_reset_otps(expires_at);

ALTER TABLE public.password_reset_otps ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.password_reset_otps FROM anon, authenticated;

COMMENT ON TABLE public.password_reset_otps IS
  'OTP-based password recovery. All access via service-role client; no RLS policies on purpose — anon/authenticated have zero read or write access.';
