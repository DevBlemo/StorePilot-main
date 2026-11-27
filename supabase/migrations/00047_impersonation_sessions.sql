-- ============================================================================
-- STOREPILOT — Admin impersonation sessions
-- ─────────────────────────────────────────────────────────────────────────────
-- Step 6 of the admin-hardening plan. Tracks every time a platform admin
-- views the customer-facing dashboard AS a specific tenant user.
--
-- How it works at the application layer (see src/lib/admin/impersonation.ts):
--
--   1. Admin clicks "Impersonate <user>" inside an active support session.
--   2. Server creates a row in impersonation_sessions + writes to
--      platform_audit + generates a one-time Supabase magic-link URL
--      for the target user (via supabase.auth.admin.generateLink).
--   3. Admin opens the URL in a *private/incognito window* — that
--      browser context becomes the target user. The admin's main
--      browser keeps its admin session intact.
--   4. When done, admin closes the incognito window AND clicks "End
--      impersonation" back in /admin so the row's ended_at is set.
--      (Closing the window alone doesn't log the end; explicit close
--      is required for a clean audit trail.)
--
-- Why a separate window: Supabase auth cookies are origin-scoped.
-- Opening the magic link in the same browser context would replace
-- the admin's auth cookie, killing the admin session. Production
-- deployments with a separate admin subdomain side-step this.
--
-- Pre-condition: the admin must have an active support session for
-- the target user's org. Without one, the platform_admin's RLS
-- doesn't grant access to profiles, so they can't even look up the
-- target user's email to impersonate. This is by design.
-- ============================================================================

-- ─── 1. impersonation_sessions TABLE ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.impersonation_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  reason text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ended_at timestamptz,
  ended_reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,

  CONSTRAINT impersonation_window_check CHECK (expires_at > started_at)
);

CREATE INDEX IF NOT EXISTS idx_impersonation_sessions_active_admin
  ON public.impersonation_sessions(admin_id, expires_at)
  WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_impersonation_sessions_target_user
  ON public.impersonation_sessions(target_user_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_impersonation_sessions_target_org
  ON public.impersonation_sessions(target_org_id, started_at DESC);

COMMENT ON TABLE public.impersonation_sessions IS
  'Per-admin "view as tenant user" sessions. Created when an admin generates a magic-link to log in as someone. Auditable, time-boxed, ended explicitly. Not the auth session itself — that lives in Supabase auth.';

ALTER TABLE public.impersonation_sessions ENABLE ROW LEVEL SECURITY;

-- Admins read their own.
DROP POLICY IF EXISTS impersonation_self_read ON public.impersonation_sessions;
CREATE POLICY impersonation_self_read ON public.impersonation_sessions
  FOR SELECT TO authenticated
  USING (admin_id = auth.uid());

-- Tenants read sessions targeting their org — so customers can see who
-- impersonated their users and when, in their audit log.
DROP POLICY IF EXISTS impersonation_tenant_read ON public.impersonation_sessions;
CREATE POLICY impersonation_tenant_read ON public.impersonation_sessions
  FOR SELECT TO authenticated
  USING (target_org_id = public.get_tenant_id());

-- All writes go through SECURITY DEFINER RPCs.

-- ─── 2. admin_start_impersonation ──────────────────────────────────────────
-- Records the session row + writes an audit event. Returns the row so
-- the caller can use its id (e.g. to end the session later).
--
-- Constraints:
--   - support tier or higher
--   - active support session for the target org REQUIRED (this is the
--     additional gate over just "you're an admin")
--   - reason ≥ 10 chars (impersonation is higher-impact than a read)
--   - duration 5–120 min (default 30; max 2h)
--   - target_user must belong to target_org_id

CREATE OR REPLACE FUNCTION public.admin_start_impersonation(
  p_target_user_id uuid,
  p_reason text,
  p_duration_minutes integer DEFAULT 30
) RETURNS public.impersonation_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_target_org_id uuid;
  v_session public.impersonation_sessions;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_start_impersonation: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'admin_start_impersonation: reason must be at least 10 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_duration_minutes < 5 OR p_duration_minutes > 120 THEN
    RAISE EXCEPTION 'admin_start_impersonation: duration_minutes must be 5..120 (got %)', p_duration_minutes
      USING ERRCODE = 'check_violation';
  END IF;

  -- Look up the target user's org. profiles is session-gated, but this
  -- function is SECURITY DEFINER so the RLS doesn't apply.
  SELECT org_id INTO v_target_org_id
  FROM public.profiles
  WHERE id = p_target_user_id;

  IF v_target_org_id IS NULL THEN
    RAISE EXCEPTION 'admin_start_impersonation: target user % not found', p_target_user_id
      USING ERRCODE = 'no_data_found';
  END IF;

  -- Require an active support session for that org.
  IF NOT public.has_active_support_session(v_target_org_id) THEN
    RAISE EXCEPTION 'admin_start_impersonation: requires an active support session for org %', v_target_org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO public.impersonation_sessions (
    admin_id, target_user_id, target_org_id, reason, expires_at
  ) VALUES (
    v_admin, p_target_user_id, v_target_org_id, trim(p_reason),
    now() + make_interval(mins => p_duration_minutes)
  )
  RETURNING * INTO v_session;

  PERFORM public.record_platform_audit(
    'impersonation_session', v_session.id::text, 'start',
    v_target_org_id, NULL,
    NULL, to_jsonb(v_session), trim(p_reason),
    jsonb_build_object(
      'target_user_id', p_target_user_id,
      'duration_minutes', p_duration_minutes,
      'expires_at', v_session.expires_at
    )
  );

  RETURN v_session;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_start_impersonation(uuid, text, integer) TO authenticated;

-- ─── 3. admin_end_impersonation ────────────────────────────────────────────
-- Mark the session ended. Idempotent — already-ended sessions return as-is.
-- Anyone can end their own; superadmin can force-end anyone's.

CREATE OR REPLACE FUNCTION public.admin_end_impersonation(
  p_session_id uuid,
  p_ended_reason text DEFAULT NULL
) RETURNS public.impersonation_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_before public.impersonation_sessions;
  v_after public.impersonation_sessions;
BEGIN
  SELECT * INTO v_before FROM public.impersonation_sessions
  WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_end_impersonation: session % not found', p_session_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF v_before.admin_id <> v_admin AND NOT public.platform_admin_at_least('superadmin') THEN
    RAISE EXCEPTION 'admin_end_impersonation: can only end your own impersonation sessions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.ended_at IS NOT NULL THEN
    RETURN v_before;
  END IF;

  UPDATE public.impersonation_sessions
  SET ended_at = now(),
      ended_reason = COALESCE(NULLIF(trim(p_ended_reason), ''), 'closed_by_admin')
  WHERE id = p_session_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'impersonation_session', p_session_id::text, 'end',
    v_after.target_org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_ended_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_end_impersonation(uuid, text) TO authenticated;
