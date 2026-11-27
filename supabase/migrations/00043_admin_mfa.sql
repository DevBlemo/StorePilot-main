-- ============================================================================
-- STOREPILOT — Admin MFA support (TOTP + recovery codes)
-- ─────────────────────────────────────────────────────────────────────────────
-- Step 2.5 of the admin-hardening plan. Layers MFA on top of the existing
-- Supabase auth for platform admins:
--
--   - platform_admins.last_mfa_at     — last time the admin passed a TOTP
--                                       challenge. Layout uses this to
--                                       force re-verify every 4h, even
--                                       within the same Supabase session.
--   - platform_admin_recovery_codes   — 10 one-shot codes per admin,
--                                       hashed at rest. Used when the
--                                       authenticator device is lost.
--
-- Supabase ships TOTP factors out of the box (auth.mfa.enroll, .challenge,
-- .verify). All we add here is the freshness-tracking column and the
-- recovery-code surface. The actual TOTP factor lives in auth.mfa_factors
-- (managed by Supabase, not us).
-- ============================================================================

-- ─── 1. LAST_MFA_AT ────────────────────────────────────────────────────────
-- NULL until the admin completes their first TOTP challenge. The layout
-- treats NULL as "not yet verified this session" → redirects to
-- /admin/verify-mfa.

ALTER TABLE public.platform_admins
  ADD COLUMN IF NOT EXISTS last_mfa_at timestamptz;

COMMENT ON COLUMN public.platform_admins.last_mfa_at IS
  'Most recent TOTP challenge passed by this admin. The admin layout enforces a 4-hour freshness window — older → re-verify before any protected page renders.';

-- Helper called from the verify-mfa server action after Supabase confirms
-- the TOTP code. SECURITY DEFINER so the admin can update their own row
-- without needing UPDATE on platform_admins (which is superadmin-only).

CREATE OR REPLACE FUNCTION public.platform_admin_touch_mfa()
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := now();
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'platform_admin_touch_mfa: not a platform admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.platform_admins
  SET last_mfa_at = v_now
  WHERE user_id = auth.uid();

  RETURN v_now;
END;
$$;

GRANT EXECUTE ON FUNCTION public.platform_admin_touch_mfa() TO authenticated;

-- ─── 2. RECOVERY CODES ─────────────────────────────────────────────────────
-- Stored hashed (SHA-256 with a per-code random salt). Each code is
-- single-use; `used_at` is set when consumed and the row stays for audit.

CREATE TABLE IF NOT EXISTS public.platform_admin_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES public.platform_admins(user_id) ON DELETE CASCADE,
  -- We store the full HMAC-SHA256(salt + code) hex. Verification recomputes
  -- and compares in constant time. See src/lib/admin/mfa.ts for the recipe.
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_admin_recovery_codes_admin
  ON public.platform_admin_recovery_codes(admin_id) WHERE used_at IS NULL;

COMMENT ON TABLE public.platform_admin_recovery_codes IS
  'One-shot recovery codes issued during TOTP enrolment. Used to regain access if the authenticator device is lost. Stored hashed; used_at flips on consumption.';

ALTER TABLE public.platform_admin_recovery_codes ENABLE ROW LEVEL SECURITY;

-- Admins can SELECT only their own recovery codes (to count how many are
-- unused, for the UI nag "you have N codes left"). The actual hashes are
-- still hashes; even self-reads can't recover the plaintext.
DROP POLICY IF EXISTS recovery_codes_self_read ON public.platform_admin_recovery_codes;
CREATE POLICY recovery_codes_self_read ON public.platform_admin_recovery_codes
  FOR SELECT TO authenticated
  USING (admin_id = auth.uid());

-- All writes go through SECURITY DEFINER functions below — no direct
-- INSERT / UPDATE / DELETE from tenant clients.

-- Issue: generate + persist a fresh batch of recovery codes. The caller
-- (server action) supplies pre-hashed values so the plaintext lives in
-- Node memory only long enough to display once. Returns the inserted row
-- count so the UI can sanity-check.

CREATE OR REPLACE FUNCTION public.platform_admin_issue_recovery_codes(
  p_hashes text[]
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inserted int;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'platform_admin_issue_recovery_codes: not a platform admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Wipe any existing codes for this admin and replace. Re-issuing
  -- invalidates the old set — important if the admin suspects an old
  -- printout was lost.
  DELETE FROM public.platform_admin_recovery_codes
  WHERE admin_id = auth.uid();

  INSERT INTO public.platform_admin_recovery_codes (admin_id, code_hash)
  SELECT auth.uid(), unnest(p_hashes);

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

GRANT EXECUTE ON FUNCTION public.platform_admin_issue_recovery_codes(text[]) TO authenticated;

-- Consume: attempt to mark a single matching unused code as used.
-- Returns true on success. The caller pre-hashes the user-typed code
-- using the same recipe and passes the hash, so this function never
-- sees the plaintext.

CREATE OR REPLACE FUNCTION public.platform_admin_consume_recovery_code(
  p_hash text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'platform_admin_consume_recovery_code: not a platform admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Find an unused matching code. FOR UPDATE serialises concurrent
  -- attempts (same code used twice in flight) so the second one returns
  -- false.
  SELECT id INTO v_id
  FROM public.platform_admin_recovery_codes
  WHERE admin_id = auth.uid()
    AND code_hash = p_hash
    AND used_at IS NULL
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.platform_admin_recovery_codes
  SET used_at = now()
  WHERE id = v_id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.platform_admin_consume_recovery_code(text) TO authenticated;
