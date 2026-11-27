-- ============================================================================
-- STOREPILOT — Platform admin role tiers
-- ─────────────────────────────────────────────────────────────────────────────
-- Step 1 of the admin-hardening plan. Replaces the single-tier model
-- (every platform admin can do everything) with four tiers:
--
--   viewer      — read aggregates + dashboards. No PII, no writes.
--   support     — read tenant data (via support session, added later).
--                 Grant overrides, reset passwords. Cannot delete or
--                 change plans.
--   admin       — viewer + support + plan/capability/subscription writes.
--                 Can soft-delete (added later).
--   superadmin  — admin + delete platform admins, archive plans, change
--                 platform settings. Founder-level access.
--
-- Existing `is_platform_admin()` keeps returning TRUE for any role so
-- existing read RLS doesn't suddenly break. New helpers added here
-- gate the actual write surface:
--
--   platform_admin_role()           — current user's role or NULL
--   platform_admin_at_least(role)   — true if current user is ≥ p_role
--
-- All admin_* RPCs are updated to require `platform_admin_at_least('admin')`
-- instead of just `is_platform_admin()`. Tightening reads (so `viewer`
-- can't see PII) is intentionally deferred to the support-sessions step
-- so we don't break the founder workflow before alternatives exist.
-- ============================================================================

-- ─── ROLE ENUM ──────────────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE public.platform_admin_role AS ENUM (
    'viewer',
    'support',
    'admin',
    'superadmin'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─── ROLE COLUMN ────────────────────────────────────────────────────────────
-- Default 'viewer' so newly-inserted admins start with the LEAST access.
-- Anyone added today (just the founder) gets promoted to 'superadmin'
-- by the backfill below.

ALTER TABLE public.platform_admins
  ADD COLUMN IF NOT EXISTS role public.platform_admin_role NOT NULL DEFAULT 'viewer';

-- Promote any pre-existing admin to superadmin. There should be at most
-- one row right now (the founder); if there are more, they're trusted
-- operators added before role tiers existed.
UPDATE public.platform_admins
SET role = 'superadmin'
WHERE role = 'viewer'  -- only touch defaults; respect any explicit role
  AND added_at <= now();

-- ─── ROLE-CHECK HELPERS ─────────────────────────────────────────────────────
-- platform_admin_role() — returns the current user's role, or NULL if not
-- a platform admin. SECURITY DEFINER so RLS on platform_admins doesn't
-- shadow lookups when called from RLS policies (same reason
-- is_platform_admin() is DEFINER).

CREATE OR REPLACE FUNCTION public.platform_admin_role()
RETURNS public.platform_admin_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role FROM public.platform_admins WHERE user_id = auth.uid();
$$;

COMMENT ON FUNCTION public.platform_admin_role() IS
  'Current user''s platform-admin role (or NULL). Use platform_admin_at_least() for tier checks.';

-- platform_admin_at_least(p_role) — ordinal comparison on the enum.
-- Postgres enums are ordered by declaration order, so 'viewer' < 'support'
-- < 'admin' < 'superadmin'.

CREATE OR REPLACE FUNCTION public.platform_admin_at_least(
  p_role public.platform_admin_role
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_admins
    WHERE user_id = auth.uid()
      AND role >= p_role
  );
$$;

COMMENT ON FUNCTION public.platform_admin_at_least(public.platform_admin_role) IS
  'True if caller is a platform admin at or above the given tier. Enum order: viewer < support < admin < superadmin.';

GRANT EXECUTE ON FUNCTION public.platform_admin_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_admin_at_least(public.platform_admin_role) TO authenticated;

-- ─── TIGHTEN ADMIN RPCS ─────────────────────────────────────────────────────
-- Every admin_* RPC currently checks `is_platform_admin()` — that returns
-- TRUE for any role including 'viewer'. Replace each with the right tier
-- floor. CREATE OR REPLACE swaps the body in place; signatures unchanged.

-- 1) admin_set_subscription_plan — plan change is an `admin` action.
CREATE OR REPLACE FUNCTION public.admin_set_subscription_plan(
  p_org_id uuid,
  p_plan_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_before public.subscriptions;
  v_after public.subscriptions;
  v_period RECORD;
  v_anchor smallint;
BEGIN
  IF NOT public.platform_admin_at_least('admin') THEN
    RAISE EXCEPTION 'admin_set_subscription_plan: requires admin tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = p_plan_id AND is_active) THEN
    RAISE EXCEPTION 'admin_set_subscription_plan: plan % not found or inactive', p_plan_id
      USING ERRCODE = 'no_data_found';
  END IF;

  SELECT * INTO v_before FROM public.subscriptions WHERE org_id = p_org_id FOR UPDATE;

  IF NOT FOUND THEN
    v_anchor := LEAST(28, GREATEST(1, EXTRACT(DAY FROM now())::int))::smallint;
    SELECT * INTO v_period FROM public.compute_billing_period(v_anchor, now());

    INSERT INTO public.subscriptions (
      org_id, plan_id, status,
      current_period_start, current_period_end,
      billing_anchor_day, metadata
    ) VALUES (
      p_org_id, p_plan_id, 'active',
      v_period.period_start, v_period.period_end,
      v_anchor, jsonb_build_object('created_by_admin', true)
    )
    RETURNING * INTO v_after;
  ELSE
    UPDATE public.subscriptions
    SET plan_id = p_plan_id
    WHERE id = v_before.id
    RETURNING * INTO v_after;
  END IF;

  INSERT INTO public.billing_events (
    org_id, subscription_id, event_type,
    from_plan_id, to_plan_id, from_status, to_status,
    actor_id, payload
  ) VALUES (
    v_after.org_id, v_after.id,
    CASE WHEN v_before.id IS NULL THEN 'subscription_created' ELSE 'plan_changed' END,
    v_before.plan_id, v_after.plan_id, v_before.status, v_after.status,
    v_actor, jsonb_build_object('reason', p_reason)
  );

  INSERT INTO public.capability_audit (
    entity_type, entity_id, action,
    actor_id, org_id, before, after, reason
  ) VALUES (
    'subscription', v_after.id::text,
    CASE WHEN v_before.id IS NULL THEN 'create' ELSE 'update' END,
    v_actor, v_after.org_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

-- 2) admin_set_branch_plan — plan change variant.
CREATE OR REPLACE FUNCTION public.admin_set_branch_plan(
  p_branch_id uuid,
  p_plan_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.branch_subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_org_id uuid;
  v_before public.branch_subscriptions;
  v_after public.branch_subscriptions;
BEGIN
  IF NOT public.platform_admin_at_least('admin') THEN
    RAISE EXCEPTION 'admin_set_branch_plan: requires admin tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT org_id INTO v_org_id FROM public.branches WHERE id = p_branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_set_branch_plan: branch % not found', p_branch_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = p_plan_id AND is_active) THEN
    RAISE EXCEPTION 'admin_set_branch_plan: plan % not found or inactive', p_plan_id
      USING ERRCODE = 'no_data_found';
  END IF;

  SELECT * INTO v_before FROM public.branch_subscriptions WHERE branch_id = p_branch_id;

  INSERT INTO public.branch_subscriptions (branch_id, org_id, plan_id, status, metadata)
  VALUES (p_branch_id, v_org_id, p_plan_id, 'active', jsonb_build_object('reason', p_reason))
  ON CONFLICT (branch_id) DO UPDATE
    SET plan_id = EXCLUDED.plan_id,
        metadata = EXCLUDED.metadata
  RETURNING * INTO v_after;

  INSERT INTO public.billing_events (
    org_id, subscription_id, event_type,
    from_plan_id, to_plan_id,
    actor_id, payload
  ) VALUES (
    v_org_id, NULL, 'branch_plan_changed',
    v_before.plan_id, v_after.plan_id,
    v_actor, jsonb_build_object('branch_id', p_branch_id, 'reason', p_reason)
  );

  INSERT INTO public.capability_audit (
    entity_type, entity_id, action,
    actor_id, org_id, before, after, reason
  ) VALUES (
    'branch_subscription', p_branch_id::text,
    CASE WHEN v_before.branch_id IS NULL THEN 'create' ELSE 'update' END,
    v_actor, v_org_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

-- 3) admin_clear_branch_plan — admin tier.
CREATE OR REPLACE FUNCTION public.admin_clear_branch_plan(
  p_branch_id uuid,
  p_reason text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_before public.branch_subscriptions;
BEGIN
  IF NOT public.platform_admin_at_least('admin') THEN
    RAISE EXCEPTION 'admin_clear_branch_plan: requires admin tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.branch_subscriptions WHERE branch_id = p_branch_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  DELETE FROM public.branch_subscriptions WHERE branch_id = p_branch_id;

  INSERT INTO public.capability_audit (
    entity_type, entity_id, action,
    actor_id, org_id, before, after, reason
  ) VALUES (
    'branch_subscription', p_branch_id::text, 'delete',
    v_actor, v_before.org_id,
    to_jsonb(v_before), NULL, p_reason
  );
END;
$$;

-- 4) admin_grant_override — `support` tier is enough for this (granting
-- comp / beta access is a common support action). Once support sessions
-- exist, this might be tightened further or expanded.
CREATE OR REPLACE FUNCTION public.admin_grant_override(
  p_org_id uuid,
  p_branch_id uuid,
  p_capability_key text,
  p_value jsonb,
  p_reason text,
  p_expires_at timestamptz DEFAULT NULL
) RETURNS public.capability_overrides
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_scope public.capability_scope;
  v_after public.capability_overrides;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_grant_override: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'admin_grant_override: reason is required (non-empty string)'
      USING ERRCODE = 'check_violation';
  END IF;

  v_scope := CASE WHEN p_branch_id IS NULL THEN 'org' ELSE 'branch' END;

  IF p_branch_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_branch_id AND org_id = p_org_id) THEN
      RAISE EXCEPTION 'admin_grant_override: branch % does not belong to org %',
        p_branch_id, p_org_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.capabilities WHERE key = p_capability_key) THEN
    RAISE EXCEPTION 'admin_grant_override: capability % not found', p_capability_key
      USING ERRCODE = 'no_data_found';
  END IF;

  INSERT INTO public.capability_overrides (
    scope, org_id, branch_id, capability_key,
    value, reason, granted_by, expires_at
  ) VALUES (
    v_scope, p_org_id, p_branch_id, p_capability_key,
    p_value, p_reason, v_actor, p_expires_at
  )
  RETURNING * INTO v_after;

  INSERT INTO public.capability_audit (
    entity_type, entity_id, action,
    actor_id, org_id, after, reason
  ) VALUES (
    'override', v_after.id::text, 'grant',
    v_actor, p_org_id, to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

-- 5) admin_revoke_override — same tier as grant (`support`).
CREATE OR REPLACE FUNCTION public.admin_revoke_override(
  p_override_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.capability_overrides
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_before public.capability_overrides;
  v_after public.capability_overrides;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_revoke_override: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.capability_overrides WHERE id = p_override_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_revoke_override: override % not found', p_override_id
      USING ERRCODE = 'no_data_found';
  END IF;
  IF v_before.revoked_at IS NOT NULL THEN
    RETURN v_before;
  END IF;

  UPDATE public.capability_overrides
  SET revoked_at = now(),
      revoked_by = v_actor
  WHERE id = p_override_id
  RETURNING * INTO v_after;

  INSERT INTO public.capability_audit (
    entity_type, entity_id, action,
    actor_id, org_id, before, after, reason
  ) VALUES (
    'override', p_override_id::text, 'revoke',
    v_actor, v_after.org_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

-- 6) admin_transition_subscription — pause/cancel/etc., admin tier.
CREATE OR REPLACE FUNCTION public.admin_transition_subscription(
  p_subscription_id uuid,
  p_new_status public.subscription_status,
  p_reason text DEFAULT NULL
) RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF NOT public.platform_admin_at_least('admin') THEN
    RAISE EXCEPTION 'admin_transition_subscription: requires admin tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN public.transition_subscription_status(
    p_subscription_id, p_new_status, v_actor, p_reason
  );
END;
$$;

-- ─── PLATFORM_ADMINS WRITE POLICY ───────────────────────────────────────────
-- Anyone can already self-read (00033). Only superadmins can add / remove
-- platform admins or change another admin's role.

DROP POLICY IF EXISTS platform_admins_admin_all ON public.platform_admins;

DROP POLICY IF EXISTS platform_admins_superadmin_write ON public.platform_admins;
CREATE POLICY platform_admins_superadmin_write ON public.platform_admins
  FOR ALL TO authenticated
  USING (public.platform_admin_at_least('superadmin'))
  WITH CHECK (public.platform_admin_at_least('superadmin'));
