-- ============================================================================
-- STOREPILOT — Platform-admin support sessions (read-side PII gate)
-- ─────────────────────────────────────────────────────────────────────────────
-- Step 5 of the admin-hardening plan. Until now, a platform admin's only
-- gate when reading tenant data was "are you in platform_admins?" From
-- this migration on, sensitive tables additionally require:
--
--   Is there a non-expired support_sessions row for THIS admin pointing
--   at THIS target org?
--
-- That session row is created via admin_open_support_session(...) — which
-- demands a reason, defaults to a 1-hour expiry (max 8h), writes a row
-- to platform_audit (visible to the customer), and shows up as a banner
-- in the admin UI.
--
-- Why this matters: it ends the "I'm a platform admin so I can read
-- everyone's customer database" anti-pattern. Every read is now scoped
-- to "an explicit support need, for a defined window, traceable end-to-end".
-- Matches the Stripe / Linear / Notion model.
--
-- Scope of this migration:
--   - support_sessions table + helpers
--   - Session-gated admin reads on: profiles, customers, orders,
--     order_items, invoices
--   - Other sensitive tables (inventory, shifts, time_clock, etc.) can
--     be added as features that need them are built.
-- ============================================================================

-- ─── 1. support_sessions TABLE ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.support_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  reason text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ended_at timestamptz,
  ended_reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,

  -- Defensive: prevent zero-or-negative duration.
  CONSTRAINT support_sessions_window_check CHECK (expires_at > started_at)
);

-- Fast lookup: "does THIS admin have an active session for THIS org?"
-- Partial index on the active state keeps the hot path tiny.
CREATE INDEX IF NOT EXISTS idx_support_sessions_active_admin_org
  ON public.support_sessions(admin_id, target_org_id, expires_at)
  WHERE ended_at IS NULL;

-- Audit / list-all-active lookups by org.
CREATE INDEX IF NOT EXISTS idx_support_sessions_active_org
  ON public.support_sessions(target_org_id, expires_at)
  WHERE ended_at IS NULL;

COMMENT ON TABLE public.support_sessions IS
  'Per-admin, per-org, time-boxed read access to tenant data. Required to satisfy session-gated RLS policies on profiles/customers/orders/invoices. Closes automatically on expiry; can be ended early.';

ALTER TABLE public.support_sessions ENABLE ROW LEVEL SECURITY;

-- Admins can SELECT their own sessions (UI: "your active sessions").
DROP POLICY IF EXISTS support_sessions_self_read ON public.support_sessions;
CREATE POLICY support_sessions_self_read ON public.support_sessions
  FOR SELECT TO authenticated
  USING (admin_id = auth.uid());

-- Tenants can SELECT sessions targeted at their own org (UI: "who
-- accessed our account, when, why").
DROP POLICY IF EXISTS support_sessions_tenant_read ON public.support_sessions;
CREATE POLICY support_sessions_tenant_read ON public.support_sessions
  FOR SELECT TO authenticated
  USING (target_org_id = public.get_tenant_id());

-- All writes go through SECURITY DEFINER RPCs — never direct INSERT/UPDATE.

-- ─── 2. HELPER FUNCTIONS ───────────────────────────────────────────────────

-- has_active_support_session(target_org_id) — the predicate used by
-- session-gated RLS policies. SECURITY DEFINER so the RLS check
-- doesn't recurse through support_sessions' own RLS.

CREATE OR REPLACE FUNCTION public.has_active_support_session(
  p_target_org_id uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.support_sessions
    WHERE admin_id = auth.uid()
      AND target_org_id = p_target_org_id
      AND ended_at IS NULL
      AND expires_at > now()
  );
$$;

GRANT EXECUTE ON FUNCTION public.has_active_support_session(uuid) TO authenticated;

-- active_support_session() — returns the row (or NULL) for the current
-- admin's currently-active session. UI banner uses this.
-- Returns at most one row; admins can only have one session open at a
-- time (admin_open_support_session enforces this).

CREATE OR REPLACE FUNCTION public.active_support_session()
RETURNS public.support_sessions
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT *
  FROM public.support_sessions
  WHERE admin_id = auth.uid()
    AND ended_at IS NULL
    AND expires_at > now()
  ORDER BY started_at DESC
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.active_support_session() TO authenticated;

-- ─── 3. admin_open_support_session ─────────────────────────────────────────
-- Creates a session row + audits it. Constraints:
--   - support tier or higher
--   - reason required (≥ 5 chars, trimmed)
--   - duration 5–480 minutes (8h max)
--   - one active session at a time per admin — opens auto-close any
--     prior open one (with ended_reason='superseded')

CREATE OR REPLACE FUNCTION public.admin_open_support_session(
  p_target_org_id uuid,
  p_reason text,
  p_duration_minutes integer DEFAULT 60
) RETURNS public.support_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_session public.support_sessions;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_open_support_session: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'admin_open_support_session: reason must be at least 5 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_duration_minutes < 5 OR p_duration_minutes > 480 THEN
    RAISE EXCEPTION 'admin_open_support_session: duration_minutes must be 5..480 (got %)', p_duration_minutes
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.organisations WHERE id = p_target_org_id) THEN
    RAISE EXCEPTION 'admin_open_support_session: org % not found', p_target_org_id
      USING ERRCODE = 'no_data_found';
  END IF;

  -- Auto-close any other open session for this admin (one at a time).
  UPDATE public.support_sessions
  SET ended_at = now(),
      ended_reason = 'superseded'
  WHERE admin_id = v_admin
    AND ended_at IS NULL
    AND expires_at > now();

  INSERT INTO public.support_sessions (
    admin_id, target_org_id, reason,
    expires_at
  ) VALUES (
    v_admin, p_target_org_id, trim(p_reason),
    now() + make_interval(mins => p_duration_minutes)
  )
  RETURNING * INTO v_session;

  PERFORM public.record_platform_audit(
    'support_session', v_session.id::text, 'open',
    p_target_org_id, NULL,
    NULL, to_jsonb(v_session), trim(p_reason),
    jsonb_build_object(
      'duration_minutes', p_duration_minutes,
      'expires_at', v_session.expires_at
    )
  );

  RETURN v_session;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_open_support_session(uuid, text, integer) TO authenticated;

-- ─── 4. admin_close_support_session ────────────────────────────────────────
-- End a session early. Anyone can close their own session; superadmins
-- can close anyone's (in case of an admin walking away without closing).

CREATE OR REPLACE FUNCTION public.admin_close_support_session(
  p_session_id uuid,
  p_ended_reason text DEFAULT NULL
) RETURNS public.support_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_before public.support_sessions;
  v_after public.support_sessions;
BEGIN
  SELECT * INTO v_before FROM public.support_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_close_support_session: session % not found', p_session_id
      USING ERRCODE = 'no_data_found';
  END IF;

  -- Authorisation: own session, OR superadmin force-close.
  IF v_before.admin_id <> v_admin AND NOT public.platform_admin_at_least('superadmin') THEN
    RAISE EXCEPTION 'admin_close_support_session: can only close your own sessions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.ended_at IS NOT NULL THEN
    -- Already closed — idempotent.
    RETURN v_before;
  END IF;

  UPDATE public.support_sessions
  SET ended_at = now(),
      ended_reason = COALESCE(NULLIF(trim(p_ended_reason), ''), 'closed_by_admin')
  WHERE id = p_session_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'support_session', p_session_id::text, 'close',
    v_after.target_org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_ended_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_close_support_session(uuid, text) TO authenticated;

-- ─── 5. SESSION-GATED ADMIN READ POLICIES ──────────────────────────────────
-- Replace any prior blanket admin read policies on sensitive tables with
-- ones that require an active support session for the target org.
-- The existing tenant policies (`<table>_tenant` / `<table>_org_select`)
-- stay intact — tenant users keep reading their own data normally.

-- profiles: had `profiles_admin_read` from 00038. Drop + replace.
DROP POLICY IF EXISTS profiles_admin_read ON public.profiles;
DROP POLICY IF EXISTS profiles_admin_session_read ON public.profiles;
CREATE POLICY profiles_admin_session_read ON public.profiles
  FOR SELECT TO authenticated
  USING (public.has_active_support_session(org_id));

-- customers: no prior admin policy; add one gated by session.
DROP POLICY IF EXISTS customers_admin_session_read ON public.customers;
CREATE POLICY customers_admin_session_read ON public.customers
  FOR SELECT TO authenticated
  USING (public.has_active_support_session(org_id));

-- orders + order_items
DROP POLICY IF EXISTS orders_admin_session_read ON public.orders;
CREATE POLICY orders_admin_session_read ON public.orders
  FOR SELECT TO authenticated
  USING (public.has_active_support_session(org_id));

DROP POLICY IF EXISTS order_items_admin_session_read ON public.order_items;
CREATE POLICY order_items_admin_session_read ON public.order_items
  FOR SELECT TO authenticated
  USING (public.has_active_support_session(org_id));

-- invoices (org_id is on the invoice itself; line items inherit via FK
-- and are protected by the existing per-tenant RLS on invoice_items)
DROP POLICY IF EXISTS invoices_admin_session_read ON public.invoices;
CREATE POLICY invoices_admin_session_read ON public.invoices
  FOR SELECT TO authenticated
  USING (public.has_active_support_session(org_id));

-- payments — financial data, should also be session-gated.
DROP POLICY IF EXISTS payments_admin_session_read ON public.payments;
CREATE POLICY payments_admin_session_read ON public.payments
  FOR SELECT TO authenticated
  USING (public.has_active_support_session(org_id));

-- audit_logs (tenant side — different from platform_audit which uses
-- a wider read policy intentionally so admins can investigate without
-- a session).
DROP POLICY IF EXISTS audit_logs_admin_session_read ON public.audit_logs;
CREATE POLICY audit_logs_admin_session_read ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.has_active_support_session(org_id));

-- NOTE: We intentionally leave organisations + branches + subscriptions +
-- plans + capabilities + platform_audit + billing_events readable by
-- platform admins without a session. They're metadata, not PII —
-- admins need to find orgs / inspect subscription state without a
-- separate gate.
