-- ============================================================================
-- STOREPILOT — Custom 6-digit OTP table for signup verification
-- ─────────────────────────────────────────────────────────────────────────────
-- Replaces the prior Supabase-managed signup OTP with a code generated and
-- emailed by our own infrastructure (Resend SDK + React Email template).
-- The flow mirrors the password-reset OTP design from 00058:
--
--   request_otp  → create unconfirmed auth.users row (admin API),
--                  INSERT row here with code_hash + business metadata.
--                  Cookie sp_signup_otp_id holds the row id for the next step.
--   verify_otp   → SELECT by id, compare code_hash, set verified_at, then:
--                    1. flip the auth.users row to email_confirmed_at=now()
--                    2. issue a session via generateLink → verifyOtp (no
--                       password handling required server-side)
--                    3. run complete_signup RPC to provision the tenant
--   resend       → UPDATE same row: new code_hash, expires_at, resend_count++
--
-- Business metadata (business_name, industry, first_name, last_name,
-- selected_plan, billing_cycle) is captured up front and replayed at
-- complete_signup time, exactly the way the OLD flow stashed it in
-- auth.users.user_metadata. Storing here means the data is gone the moment
-- the OTP row is consumed, instead of lingering in user_metadata forever.
--
-- Why hash the code? Same reason as password_reset_otps:
--   * DB leaks don't yield reusable codes during their TTL.
--   * SHA-256(code || row_id) — per-row salt blocks precomputed tables.
--
-- Lockdown: RLS enabled, NO policies → all access via service-role client
-- in server actions. authenticated/anon get zero access. The service role
-- bypasses RLS, so server-side logic still works.
-- ============================================================================

CREATE TABLE public.signup_email_otps (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  /** Points at the unconfirmed auth.users row created when the OTP was issued.
      Cleaned up via ON DELETE CASCADE if we ever decide to garbage-collect
      orphaned unconfirmed users. */
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email         text NOT NULL,
  /** Signup metadata captured at form submit, replayed at provisioning time. */
  business_name text NOT NULL,
  industry      public.industry_type NOT NULL,
  first_name    text NOT NULL,
  last_name     text NOT NULL,
  /** Optional: chosen on the marketing pricing page; forwarded to /checkout
      after onboarding. NULL when the user signed up from the bare /register. */
  selected_plan  text,
  billing_cycle  text CHECK (billing_cycle IS NULL OR billing_cycle IN ('monthly', 'yearly')),
  /** SHA-256(code || id) hex — never store the plaintext code. */
  code_hash     text NOT NULL,
  expires_at    timestamptz NOT NULL,
  /** Set when the user types the correct code. Until consumed_at is also
      set, this row authorises the "create session + provision tenant" step. */
  verified_at   timestamptz,
  /** Set after the tenant is provisioned. Row is dead after this. */
  consumed_at   timestamptz,
  /** Count of failed verify attempts. Locked when >= 5. */
  attempts      integer NOT NULL DEFAULT 0,
  /** Count of resend OTP requests against this record. Capped at 3. */
  resend_count  integer NOT NULL DEFAULT 0,
  /** Throttles back-to-back resends to ≥ 60s apart. */
  last_sent_at  timestamptz NOT NULL DEFAULT now(),
  ip_address    inet,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_signup_email_otps_user_id
  ON public.signup_email_otps(user_id);

CREATE INDEX idx_signup_email_otps_email
  ON public.signup_email_otps(email);

CREATE INDEX idx_signup_email_otps_expires_at
  ON public.signup_email_otps(expires_at);

ALTER TABLE public.signup_email_otps ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.signup_email_otps FROM anon, authenticated;

COMMENT ON TABLE public.signup_email_otps IS
  'OTP-based signup verification. All access via service-role client; no RLS policies on purpose — anon/authenticated have zero read or write access.';
