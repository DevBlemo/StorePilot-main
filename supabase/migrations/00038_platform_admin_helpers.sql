-- ============================================================================
-- STOREPILOT — Platform-admin Cross-Tenant RLS + Admin RPCs
-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 3 of the capability/subscription rollout. Existing RLS scopes
-- every table to the caller's `tenant_id` JWT claim, which is exactly
-- right for tenant users — but blocks the platform admin (the developer)
-- from seeing other orgs' data in the admin UI.
--
-- This migration adds *additional* RLS policies that grant cross-tenant
-- read access to platform_admins on the tables the admin UI needs:
--   - organisations
--   - branches
--   - profiles (read-only for admin; mutations stay tenant-scoped)
--
-- The existing tenant policies stay in place. PostgreSQL combines
-- multiple permissive policies with OR, so:
--   - tenant users keep their `org_id = get_tenant_id()` access
--   - platform admins additionally pass `is_platform_admin()`
--
-- This migration also introduces SECURITY DEFINER admin RPCs that
-- perform tenant-mutation actions (change subscription plan, grant/
-- revoke overrides, set branch overrides). These are the only paths
-- application code uses to mutate subscription/override state — never
-- direct table writes.
-- ============================================================================

-- ─── CROSS-TENANT READ POLICIES ─────────────────────────────────────────────

DROP POLICY IF EXISTS orgs_admin_read ON public.organisations;
CREATE POLICY orgs_admin_read ON public.organisations
  FOR SELECT TO authenticated USING (public.is_platform_admin());

DROP POLICY IF EXISTS orgs_admin_update ON public.organisations;
CREATE POLICY orgs_admin_update ON public.organisations
  FOR UPDATE TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS branches_admin_read ON public.branches;
CREATE POLICY branches_admin_read ON public.branches
  FOR SELECT TO authenticated USING (public.is_platform_admin());

DROP POLICY IF EXISTS profiles_admin_read ON public.profiles;
CREATE POLICY profiles_admin_read ON public.profiles
  FOR SELECT TO authenticated USING (public.is_platform_admin());

-- ─── ADMIN RPC: assign org subscription to a different plan ─────────────────
-- Wraps subscription mutations + audit/billing event emission. Validates
-- the caller is a platform admin, then either UPDATEs the existing row
-- (preserving period/anchor) or INSERTs a new one if the org has none.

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
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'admin_set_subscription_plan: caller is not a platform admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = p_plan_id AND is_active) THEN
    RAISE EXCEPTION 'admin_set_subscription_plan: plan % not found or inactive', p_plan_id
      USING ERRCODE = 'no_data_found';
  END IF;

  SELECT * INTO v_before FROM public.subscriptions WHERE org_id = p_org_id FOR UPDATE;

  IF NOT FOUND THEN
    -- No existing subscription — create one with sensible defaults.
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

-- ─── ADMIN RPC: branch-level plan override (assign or clear) ────────────────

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
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'admin_set_branch_plan: caller is not a platform admin'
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
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'admin_clear_branch_plan: caller is not a platform admin'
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

-- ─── ADMIN RPC: grant a capability override ─────────────────────────────────
-- One entry point that handles org-scope and branch-scope overrides
-- uniformly. Returns the inserted row so admin UI can show the new id.

CREATE OR REPLACE FUNCTION public.admin_grant_override(
  p_org_id uuid,
  p_branch_id uuid,        -- NULL for org-scope overrides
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
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'admin_grant_override: caller is not a platform admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'admin_grant_override: reason is required (non-empty string)'
      USING ERRCODE = 'check_violation';
  END IF;

  v_scope := CASE WHEN p_branch_id IS NULL THEN 'org' ELSE 'branch' END;

  IF p_branch_id IS NOT NULL THEN
    -- Verify branch belongs to org we were told.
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
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'admin_revoke_override: caller is not a platform admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.capability_overrides WHERE id = p_override_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_revoke_override: override % not found', p_override_id
      USING ERRCODE = 'no_data_found';
  END IF;
  IF v_before.revoked_at IS NOT NULL THEN
    -- Already revoked — return as-is, idempotent.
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

-- ─── ADMIN RPC: change subscription status via the FSM ──────────────────────
-- Thin wrapper so the admin UI doesn't import the underlying transition
-- function (which is also called from automated billing-state code).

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
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'admin_transition_subscription: caller is not a platform admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN public.transition_subscription_status(
    p_subscription_id, p_new_status, v_actor, p_reason
  );
END;
$$;

-- ─── GRANTS ─────────────────────────────────────────────────────────────────
-- Functions are SECURITY DEFINER and self-gate via is_platform_admin().
-- Granting EXECUTE to authenticated is safe because non-admins trigger
-- the early `insufficient_privilege` error.

GRANT EXECUTE ON FUNCTION public.admin_set_subscription_plan(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_branch_plan(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_clear_branch_plan(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_grant_override(uuid, uuid, text, jsonb, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_override(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_transition_subscription(uuid, public.subscription_status, text) TO authenticated;
