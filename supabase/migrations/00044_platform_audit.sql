-- ============================================================================
-- STOREPILOT — Platform audit consolidation
-- ─────────────────────────────────────────────────────────────────────────────
-- Step 3 of the admin-hardening plan. Promotes the existing
-- `capability_audit` table into a richer, universal `platform_audit` log
-- that captures every admin (and tenant-admin) action against
-- platform-controlled state.
--
-- Schema upgrades on top of capability_audit:
--   - actor_kind        ('platform_admin' / 'tenant_admin' / 'system')
--   - actor_role         (role at time of action — frozen, even if later changed)
--   - branch_id          (for branch-scoped events)
--   - request_ip         (forensic — populated from server actions later)
--   - request_user_agent (forensic — populated from server actions later)
--   - metadata           (free-form jsonb for context the schema doesn't cover)
--
-- One write path: every admin_* RPC + tenant_change_* RPC + audit triggers
-- call `record_platform_audit(...)`. Direct INSERTs are no longer the
-- pattern.
--
-- Migration plan:
--   1. CREATE platform_audit with the new schema.
--   2. Copy every row from capability_audit into it.
--   3. Wire the helper function.
--   4. Update each admin/tenant RPC body in place (CREATE OR REPLACE).
--   5. Add triggers for membership/role changes on platform_admins.
--   6. DROP capability_audit (no longer referenced).
-- ============================================================================

-- ─── 1. PLATFORM_AUDIT TABLE ───────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.platform_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- WHO
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_kind text NOT NULL DEFAULT 'platform_admin' CHECK (
    actor_kind IN ('platform_admin', 'tenant_admin', 'tenant_user', 'system')
  ),
  -- Role at time of action — captured by the helper, frozen here so
  -- a later promotion/demotion doesn't rewrite history.
  actor_role text,

  -- WHAT
  entity_type text NOT NULL,         -- 'capability' | 'plan' | 'subscription' | 'override' | 'platform_admin' | …
  entity_id text NOT NULL,
  action text NOT NULL,              -- 'create' | 'update' | 'delete' | 'grant' | 'revoke' | 'login' | 'login_failed'

  -- WHERE
  org_id uuid REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  request_ip inet,
  request_user_agent text,

  -- WHY / DIFF
  reason text,
  before jsonb,
  after jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,

  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_audit_entity
  ON public.platform_audit(entity_type, entity_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_audit_org_time
  ON public.platform_audit(org_id, occurred_at DESC) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_platform_audit_actor
  ON public.platform_audit(actor_id, occurred_at DESC) WHERE actor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_platform_audit_action_time
  ON public.platform_audit(action, occurred_at DESC);

COMMENT ON TABLE public.platform_audit IS
  'Append-only audit log for every admin (platform + tenant) action against platform-controlled state. Mutations write here via record_platform_audit(); nothing inserts directly.';

ALTER TABLE public.platform_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_audit_tenant_read ON public.platform_audit;
CREATE POLICY platform_audit_tenant_read ON public.platform_audit
  FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (org_id IS NOT NULL AND org_id = public.get_tenant_id())
  );

DROP POLICY IF EXISTS platform_audit_admin_write ON public.platform_audit;
CREATE POLICY platform_audit_admin_write ON public.platform_audit
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- ─── 2. DATA MIGRATION ─────────────────────────────────────────────────────
-- Copy every row from capability_audit. The two tables share enough
-- fields that a direct projection works; new columns default to their
-- sensible values. Idempotent: skips if platform_audit already has rows.

DO $$
DECLARE
  v_already_migrated int;
BEGIN
  SELECT count(*) INTO v_already_migrated FROM public.platform_audit;
  IF v_already_migrated > 0 THEN
    RAISE NOTICE 'platform_audit already populated (% rows); skipping copy.', v_already_migrated;
    RETURN;
  END IF;

  -- Only copy if capability_audit still exists.
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'capability_audit'
  ) THEN
    INSERT INTO public.platform_audit (
      id, actor_id, actor_kind, actor_role,
      entity_type, entity_id, action,
      org_id,
      reason, before, after,
      occurred_at
    )
    SELECT
      id,
      actor_id,
      'platform_admin'::text,
      NULL::text,
      entity_type, entity_id, action,
      org_id,
      reason, before, after,
      occurred_at
    FROM public.capability_audit;

    RAISE NOTICE 'Migrated % rows from capability_audit to platform_audit.',
      (SELECT count(*) FROM public.platform_audit);
  END IF;
END $$;

-- ─── 3. record_platform_audit HELPER ───────────────────────────────────────
-- The single write path. Captures the actor's role at call time and
-- defaults actor_kind based on whether the caller is a platform admin
-- or a tenant user. Callers can override actor_kind/actor_role for
-- trigger-driven audits where the caller context is known.

CREATE OR REPLACE FUNCTION public.record_platform_audit(
  p_entity_type text,
  p_entity_id text,
  p_action text,
  p_org_id uuid DEFAULT NULL,
  p_branch_id uuid DEFAULT NULL,
  p_before jsonb DEFAULT NULL,
  p_after jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb,
  p_actor_kind text DEFAULT NULL,
  p_actor_role text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_actor_id uuid := auth.uid();
  v_actor_kind text;
  v_actor_role text;
BEGIN
  -- Resolve actor_kind/role unless the caller forced specific values
  -- (used by triggers where auth.uid() may be NULL or misleading).
  IF p_actor_kind IS NOT NULL THEN
    v_actor_kind := p_actor_kind;
    v_actor_role := p_actor_role;
  ELSIF public.is_platform_admin() THEN
    v_actor_kind := 'platform_admin';
    v_actor_role := public.platform_admin_role()::text;
  ELSIF v_actor_id IS NOT NULL THEN
    v_actor_kind := 'tenant_user';
    SELECT role INTO v_actor_role
    FROM public.profiles
    WHERE id = v_actor_id;
  ELSE
    v_actor_kind := 'system';
    v_actor_role := NULL;
  END IF;

  INSERT INTO public.platform_audit (
    actor_id, actor_kind, actor_role,
    entity_type, entity_id, action,
    org_id, branch_id,
    reason, before, after, metadata
  ) VALUES (
    v_actor_id, v_actor_kind, v_actor_role,
    p_entity_type, p_entity_id, p_action,
    p_org_id, p_branch_id,
    p_reason, p_before, p_after, COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_platform_audit(
  text, text, text, uuid, uuid, jsonb, jsonb, text, jsonb, text, text
) TO authenticated;

-- ─── 4. RE-WIRE ADMIN / TENANT RPCs ────────────────────────────────────────
-- Each function previously did `INSERT INTO capability_audit (...)`. We
-- replace the body's audit insert with a call to record_platform_audit.
-- Function signatures and tier checks are unchanged from 00042.

-- admin_set_subscription_plan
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

  PERFORM public.record_platform_audit(
    'subscription', v_after.id::text,
    CASE WHEN v_before.id IS NULL THEN 'create' ELSE 'update' END,
    v_after.org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

-- admin_set_branch_plan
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

  PERFORM public.record_platform_audit(
    'branch_subscription', p_branch_id::text,
    CASE WHEN v_before.branch_id IS NULL THEN 'create' ELSE 'update' END,
    v_org_id, p_branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

-- admin_clear_branch_plan
CREATE OR REPLACE FUNCTION public.admin_clear_branch_plan(
  p_branch_id uuid,
  p_reason text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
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

  PERFORM public.record_platform_audit(
    'branch_subscription', p_branch_id::text, 'delete',
    v_before.org_id, p_branch_id,
    to_jsonb(v_before), NULL, p_reason
  );
END;
$$;

-- admin_grant_override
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

  PERFORM public.record_platform_audit(
    'override', v_after.id::text, 'grant',
    p_org_id, p_branch_id,
    NULL, to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

-- admin_revoke_override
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

  PERFORM public.record_platform_audit(
    'override', p_override_id::text, 'revoke',
    v_after.org_id, v_after.branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

-- transition_subscription_status — the underlying FSM (called by admin_transition_subscription)
CREATE OR REPLACE FUNCTION public.transition_subscription_status(
  p_subscription_id uuid,
  p_new_status public.subscription_status,
  p_actor_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.subscriptions;
  v_after public.subscriptions;
  v_event_type text;
BEGIN
  SELECT * INTO v_before FROM public.subscriptions WHERE id = p_subscription_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'subscription % not found', p_subscription_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF v_before.status = p_new_status THEN
    RETURN v_before;
  END IF;

  v_event_type := CASE p_new_status
    WHEN 'trialing' THEN 'trial_started'
    WHEN 'active' THEN
      CASE v_before.status
        WHEN 'trialing' THEN 'trial_converted'
        WHEN 'past_due' THEN 'payment_recovered'
        WHEN 'paused' THEN 'resumed'
        WHEN 'canceled' THEN 'cancellation_revoked'
        ELSE 'activated'
      END
    WHEN 'past_due' THEN 'payment_failed'
    WHEN 'paused' THEN 'paused'
    WHEN 'canceled' THEN 'canceled'
    WHEN 'expired' THEN 'expired'
  END;

  UPDATE public.subscriptions
  SET status = p_new_status,
      canceled_at = CASE WHEN p_new_status = 'canceled' THEN now() ELSE canceled_at END,
      grace_until = CASE WHEN p_new_status = 'past_due' THEN now() + interval '14 days' ELSE grace_until END
  WHERE id = p_subscription_id
  RETURNING * INTO v_after;

  INSERT INTO public.billing_events (
    org_id, subscription_id, event_type,
    from_plan_id, to_plan_id, from_status, to_status,
    actor_id, payload
  ) VALUES (
    v_after.org_id, v_after.id, v_event_type,
    v_after.plan_id, v_after.plan_id, v_before.status, v_after.status,
    p_actor_id, p_payload || jsonb_build_object('reason', p_reason)
  );

  PERFORM public.record_platform_audit(
    'subscription', p_subscription_id::text, 'update',
    v_after.org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

-- tenant_change_org_plan
CREATE OR REPLACE FUNCTION public.tenant_change_org_plan(
  p_plan_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_org_id uuid;
  v_before public.subscriptions;
  v_after public.subscriptions;
  v_period RECORD;
  v_anchor smallint;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'tenant_change_org_plan: not authenticated'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT org_id INTO v_org_id FROM public.profiles WHERE id = v_actor;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'tenant_change_org_plan: caller has no profile'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.is_org_admin(v_org_id) THEN
    RAISE EXCEPTION 'tenant_change_org_plan: requires org admin role'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.plans
    WHERE id = p_plan_id AND is_active AND is_public
  ) THEN
    RAISE EXCEPTION 'tenant_change_org_plan: plan % not found, inactive, or not customer-selectable', p_plan_id
      USING ERRCODE = 'no_data_found';
  END IF;

  SELECT * INTO v_before FROM public.subscriptions WHERE org_id = v_org_id FOR UPDATE;

  IF NOT FOUND THEN
    v_anchor := LEAST(28, GREATEST(1, EXTRACT(DAY FROM now())::int))::smallint;
    SELECT * INTO v_period FROM public.compute_billing_period(v_anchor, now());

    INSERT INTO public.subscriptions (
      org_id, plan_id, status,
      current_period_start, current_period_end,
      billing_anchor_day, metadata
    ) VALUES (
      v_org_id, p_plan_id, 'active',
      v_period.period_start, v_period.period_end,
      v_anchor, jsonb_build_object('created_by_tenant', true)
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
    v_actor, jsonb_build_object('reason', p_reason, 'source', 'tenant')
  );

  PERFORM public.record_platform_audit(
    'subscription', v_after.id::text,
    CASE WHEN v_before.id IS NULL THEN 'create' ELSE 'update' END,
    v_after.org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason,
    jsonb_build_object('source', 'tenant')
  );

  RETURN v_after;
END;
$$;

-- tenant_set_branch_plan
CREATE OR REPLACE FUNCTION public.tenant_set_branch_plan(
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
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'tenant_set_branch_plan: not authenticated'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT org_id INTO v_org_id FROM public.branches WHERE id = p_branch_id;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'tenant_set_branch_plan: branch % not found', p_branch_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.is_org_admin(v_org_id) THEN
    RAISE EXCEPTION 'tenant_set_branch_plan: requires org admin role'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.plans
    WHERE id = p_plan_id AND is_active AND is_public
  ) THEN
    RAISE EXCEPTION 'tenant_set_branch_plan: plan % not found / not selectable', p_plan_id
      USING ERRCODE = 'no_data_found';
  END IF;

  SELECT * INTO v_before FROM public.branch_subscriptions WHERE branch_id = p_branch_id;

  INSERT INTO public.branch_subscriptions (branch_id, org_id, plan_id, status, metadata)
  VALUES (p_branch_id, v_org_id, p_plan_id, 'active', jsonb_build_object('reason', p_reason, 'source', 'tenant'))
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
    v_actor,
    jsonb_build_object('branch_id', p_branch_id, 'reason', p_reason, 'source', 'tenant')
  );

  PERFORM public.record_platform_audit(
    'branch_subscription', p_branch_id::text,
    CASE WHEN v_before.branch_id IS NULL THEN 'create' ELSE 'update' END,
    v_org_id, p_branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason,
    jsonb_build_object('source', 'tenant')
  );

  RETURN v_after;
END;
$$;

-- tenant_clear_branch_plan
CREATE OR REPLACE FUNCTION public.tenant_clear_branch_plan(
  p_branch_id uuid,
  p_reason text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_org_id uuid;
  v_before public.branch_subscriptions;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'tenant_clear_branch_plan: not authenticated'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT org_id INTO v_org_id FROM public.branches WHERE id = p_branch_id;
  IF v_org_id IS NULL THEN RETURN; END IF;

  IF NOT public.is_org_admin(v_org_id) THEN
    RAISE EXCEPTION 'tenant_clear_branch_plan: requires org admin role'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.branch_subscriptions WHERE branch_id = p_branch_id;
  IF NOT FOUND THEN RETURN; END IF;

  DELETE FROM public.branch_subscriptions WHERE branch_id = p_branch_id;

  PERFORM public.record_platform_audit(
    'branch_subscription', p_branch_id::text, 'delete',
    v_org_id, p_branch_id,
    to_jsonb(v_before), NULL, p_reason,
    jsonb_build_object('source', 'tenant')
  );
END;
$$;

-- ─── 5. PLATFORM_ADMINS MEMBERSHIP TRIGGER ─────────────────────────────────
-- Adding, removing, or changing a platform admin's role is one of the
-- most security-critical actions on the platform. Every change is
-- audited with the actor's identity (the superadmin doing the change)
-- and the before/after state.

CREATE OR REPLACE FUNCTION public.trg_audit_platform_admins()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_action text;
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_action := 'grant';
    v_before := NULL;
    v_after := to_jsonb(NEW);
    PERFORM public.record_platform_audit(
      'platform_admin', NEW.user_id::text, v_action,
      NULL, NULL, v_before, v_after, NULL
    );
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Only audit if the role changed (other fields like notes are noise).
    IF OLD.role IS DISTINCT FROM NEW.role THEN
      PERFORM public.record_platform_audit(
        'platform_admin', NEW.user_id::text, 'update',
        NULL, NULL, to_jsonb(OLD), to_jsonb(NEW), NULL
      );
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.record_platform_audit(
      'platform_admin', OLD.user_id::text, 'revoke',
      NULL, NULL, to_jsonb(OLD), NULL, NULL
    );
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_platform_admins_audit ON public.platform_admins;
CREATE TRIGGER trg_platform_admins_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.platform_admins
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_platform_admins();

-- ─── 6. DROP capability_audit ──────────────────────────────────────────────
-- Data has been migrated above. The old name no longer exists; admin UI
-- now reads from platform_audit. If anything else somehow holds a
-- reference, this DROP will surface it loudly during migration apply.

DROP TABLE IF EXISTS public.capability_audit;
