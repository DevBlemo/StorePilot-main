-- ============================================================================
-- STOREPILOT — Tenant Billing RPCs + Lazy Period Renewal
-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 4 of the capability/subscription rollout. Adds:
--
--   tenant_change_org_plan(plan_id, reason)
--     — Lets a customer admin (Owner/Admin/Manager) self-serve a plan
--       change for their own org. No payment provider integration yet —
--       we're DB-driven by design — so the change applies immediately.
--       Once Paystack/Stripe is wired, this becomes the post-payment
--       hook rather than the user-facing entry point.
--
--   tenant_set_branch_plan / tenant_clear_branch_plan
--     — Same idea, branch-level. Org admin can put one branch on a
--       different plan than the rest of the org.
--
--   ensure_subscription_period(org_id)
--     — Lazy renewal helper: if current_period_end has passed and the
--       sub is still in a "live" state, advance the cycle. Idempotent —
--       safe to call from every page load. The capability resolver
--       calls this transparently so quota counters reset on time even
--       without a cron.
--
--   count_lifetime_quota(org_id, capability_key)
--     — For lifetime quotas (active branches/products/staff), returns
--       the actual row count from the canonical source table. The
--       customer billing page uses this so it shows real usage, not
--       the (intentionally-empty) quota_usage row for lifetime caps.
-- ============================================================================

-- ─── ROLE HELPER ────────────────────────────────────────────────────────────
-- True if the calling user is an admin within the given org.
-- Mirrors ORG_ADMIN_ROLES in src/lib/auth/permissions.ts.

CREATE OR REPLACE FUNCTION public.is_org_admin(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND org_id = p_org_id
      AND lower(role) IN ('owner', 'admin', 'administrator', 'manager', 'super_admin')
  );
$$;

COMMENT ON FUNCTION public.is_org_admin(uuid) IS
  'True if the caller is an admin in the given org. Used by tenant-side billing RPCs to gate plan changes.';

-- ─── TENANT-DRIVEN PLAN CHANGE ──────────────────────────────────────────────
-- Wraps admin_set_subscription_plan() with a tenant authorization check.
-- The customer-facing "Change plan" button calls this, never the admin
-- variant directly. Audit/event emission flows through the same path.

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

  -- Same insert/update + audit shape as admin_set_subscription_plan,
  -- but with v_actor as the caller. We don't delegate because the admin
  -- variant requires is_platform_admin().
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

-- ─── TENANT-DRIVEN BRANCH PLAN OVERRIDE ─────────────────────────────────────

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
  IF v_org_id IS NULL THEN
    RETURN;  -- nothing to clear
  END IF;

  IF NOT public.is_org_admin(v_org_id) THEN
    RAISE EXCEPTION 'tenant_clear_branch_plan: requires org admin role'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.branch_subscriptions WHERE branch_id = p_branch_id;
  IF NOT FOUND THEN RETURN; END IF;

  DELETE FROM public.branch_subscriptions WHERE branch_id = p_branch_id;

  INSERT INTO public.capability_audit (
    entity_type, entity_id, action,
    actor_id, org_id, before, after, reason
  ) VALUES (
    'branch_subscription', p_branch_id::text, 'delete',
    v_actor, v_org_id,
    to_jsonb(v_before), NULL, p_reason
  );
END;
$$;

-- ─── LAZY PERIOD RENEWAL ────────────────────────────────────────────────────
-- Idempotent. Returns the (possibly updated) subscription. Safe to call
-- on every billing-page render — costs one cheap predicate check when
-- the period is current, one UPDATE when it has passed.

CREATE OR REPLACE FUNCTION public.ensure_subscription_period(p_org_id uuid)
RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sub public.subscriptions;
BEGIN
  SELECT * INTO v_sub FROM public.subscriptions WHERE org_id = p_org_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- Only roll forward when the sub is still in a "live" state. Expired
  -- and paused subs stay frozen until manually transitioned.
  IF v_sub.current_period_end <= now()
     AND public.subscription_status_is_live(v_sub.status) THEN
    RETURN public.advance_subscription_period(v_sub.id);
  END IF;

  RETURN v_sub;
END;
$$;

GRANT EXECUTE ON FUNCTION public.ensure_subscription_period(uuid) TO authenticated;

-- ─── LIFETIME QUOTA COUNTERS ────────────────────────────────────────────────
-- Lifetime quotas are computed from canonical source tables (active rows)
-- rather than maintained as monotonic counters in quota_usage. This
-- function centralizes the (key → table) mapping so callers don't have
-- to know the schema. New lifetime quotas need a branch added here.

CREATE OR REPLACE FUNCTION public.count_lifetime_quota(
  p_org_id uuid,
  p_capability_key text
) RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count bigint;
BEGIN
  CASE p_capability_key
    WHEN 'branches.count' THEN
      SELECT count(*) INTO v_count
      FROM public.branches
      WHERE org_id = p_org_id AND is_active = true;
    WHEN 'staff.active' THEN
      SELECT count(*) INTO v_count
      FROM public.profiles
      WHERE org_id = p_org_id AND is_active = true;
    WHEN 'products.count' THEN
      SELECT count(*) INTO v_count
      FROM public.products
      WHERE org_id = p_org_id AND is_active = true;
    WHEN 'tills.count' THEN
      -- Active POS device sessions stand in for active tills until we
      -- introduce a proper tills/devices table.
      SELECT count(DISTINCT user_id) INTO v_count
      FROM public.pos_device_sessions
      WHERE org_id = p_org_id;
    ELSE
      RETURN 0;
  END CASE;

  RETURN COALESCE(v_count, 0);
END;
$$;

COMMENT ON FUNCTION public.count_lifetime_quota(uuid, text) IS
  'Live row count for lifetime-period quota capabilities. Used by the customer billing UI to show real usage; lifetime quotas don''t maintain counters in quota_usage.';

GRANT EXECUTE ON FUNCTION public.count_lifetime_quota(uuid, text) TO authenticated;

-- ─── RESOLVER LAZY-RENEWAL HOOK ─────────────────────────────────────────────
-- We update resolve_capability to call ensure_subscription_period() at
-- the top so quota windows roll forward without a cron. Marking the
-- function VOLATILE since it now performs writes.

CREATE OR REPLACE FUNCTION public.resolve_capability(
  p_branch_id uuid,
  p_capability_key text
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cap RECORD;
  v_branch RECORD;
  v_sub RECORD;
  v_branch_sub RECORD;
  v_eff_plan_id uuid;
  v_eff_plan_source text;
  v_eff_status public.subscription_status;
  v_is_live boolean;
  v_in_grace boolean := false;
  v_plan_value jsonb;
  v_override RECORD;
  v_value jsonb;
  v_source text;
  v_allowed boolean;
  v_period RECORD;
  v_used bigint := 0;
  v_limit bigint;
  v_remaining bigint;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_quota_target_branch uuid;
BEGIN
  -- 1. Capability metadata.
  SELECT key, type, default_value, scope, quota_period, is_active
  INTO v_cap
  FROM public.capabilities
  WHERE key = p_capability_key;

  IF NOT FOUND OR NOT v_cap.is_active THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'value', null,
      'source', 'unknown',
      'capability_key', p_capability_key,
      'reason', 'capability_not_found_or_inactive'
    );
  END IF;

  -- 2. Branch + org.
  SELECT id, org_id INTO v_branch
  FROM public.branches
  WHERE id = p_branch_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'value', v_cap.default_value,
      'source', 'unknown',
      'reason', 'branch_not_found',
      'capability_key', p_capability_key
    );
  END IF;

  -- 3. Lazy renewal — advance subscription period if it's gone stale.
  --    Cheap when current; one UPDATE when the cycle has rolled over.
  PERFORM public.ensure_subscription_period(v_branch.org_id);

  -- 4. Subscription resolution: branch-level override on plan beats org plan.
  SELECT * INTO v_branch_sub
  FROM public.branch_subscriptions
  WHERE branch_id = p_branch_id;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE org_id = v_branch.org_id;

  IF v_branch_sub.branch_id IS NOT NULL THEN
    v_eff_plan_id := v_branch_sub.plan_id;
    v_eff_plan_source := 'branch_plan';
    v_eff_status := public.effective_subscription_status(
      v_branch_sub.status,
      COALESCE(v_sub.grace_until, NULL),
      COALESCE(v_sub.current_period_end, now() + interval '100 years'),
      COALESCE(v_sub.cancel_at_period_end, false)
    );
  ELSIF v_sub.id IS NOT NULL THEN
    v_eff_plan_id := v_sub.plan_id;
    v_eff_plan_source := 'plan';
    v_eff_status := public.effective_subscription_status(
      v_sub.status,
      v_sub.grace_until,
      v_sub.current_period_end,
      v_sub.cancel_at_period_end
    );
  ELSE
    v_eff_plan_id := NULL;
    v_eff_plan_source := 'default';
    v_eff_status := 'expired'::public.subscription_status;
  END IF;

  v_is_live := public.subscription_status_is_live(v_eff_status);
  v_in_grace := (v_eff_status = 'past_due');

  -- 5. Plan grant.
  v_plan_value := NULL;
  IF v_is_live AND v_eff_plan_id IS NOT NULL THEN
    SELECT pc.value INTO v_plan_value
    FROM public.plan_capabilities pc
    WHERE pc.plan_id = v_eff_plan_id AND pc.capability_key = p_capability_key;
  END IF;

  -- 6. Override resolution. Branch override wins over org override.
  SELECT * INTO v_override
  FROM public.capability_overrides
  WHERE capability_key = p_capability_key
    AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at > now())
    AND (
      (scope = 'branch' AND branch_id = p_branch_id)
      OR (scope = 'org' AND org_id = v_branch.org_id)
    )
  ORDER BY (scope = 'branch') DESC, granted_at DESC
  LIMIT 1;

  IF v_override.id IS NOT NULL THEN
    v_value := v_override.value;
    v_source := CASE WHEN v_override.scope = 'branch' THEN 'branch_override' ELSE 'org_override' END;
  ELSIF v_plan_value IS NOT NULL THEN
    v_value := v_plan_value;
    v_source := v_eff_plan_source;
  ELSE
    v_value := v_cap.default_value;
    v_source := CASE
      WHEN NOT v_is_live AND v_sub.id IS NOT NULL THEN 'expired'
      ELSE 'default'
    END;
  END IF;

  -- 7. allowed: type-specific interpretation.
  v_allowed := CASE v_cap.type
    WHEN 'boolean' THEN COALESCE((v_value #>> '{}')::boolean, false)
    WHEN 'quota' THEN COALESCE((v_value #>> '{}')::bigint, 0) <> 0
    WHEN 'enum' THEN v_value IS NOT NULL AND v_value <> 'null'::jsonb
    ELSE false
  END;

  -- 8. Quota usage. Lifetime quotas now resolve their `used` count from
  --    the canonical source tables via count_lifetime_quota — that way
  --    deactivating a row immediately frees a slot and the UI sees real
  --    numbers without us maintaining a counter.
  IF v_cap.type = 'quota' THEN
    v_limit := COALESCE((v_value #>> '{}')::bigint, 0);

    IF v_cap.quota_period = 'lifetime' OR v_cap.quota_period IS NULL THEN
      v_period_start := 'epoch'::timestamptz;
      v_period_end := 'infinity'::timestamptz;
      v_used := public.count_lifetime_quota(v_branch.org_id, p_capability_key);
    ELSE
      IF v_sub.id IS NOT NULL THEN
        v_period_start := v_sub.current_period_start;
        v_period_end := v_sub.current_period_end;
      ELSE
        SELECT * INTO v_period FROM public.compute_billing_period(1::smallint, now());
        v_period_start := v_period.period_start;
        v_period_end := v_period.period_end;
      END IF;

      v_quota_target_branch := CASE WHEN v_cap.scope = 'branch' THEN p_branch_id ELSE NULL END;

      SELECT COALESCE(used_count, 0) INTO v_used
      FROM public.quota_usage
      WHERE org_id = v_branch.org_id
        AND capability_key = p_capability_key
        AND scope = v_cap.scope::public.capability_scope
        AND ((v_quota_target_branch IS NULL AND branch_id IS NULL) OR branch_id = v_quota_target_branch)
        AND period_start = v_period_start;

      v_used := COALESCE(v_used, 0);
    END IF;

    v_remaining := CASE WHEN v_limit = -1 THEN NULL ELSE GREATEST(v_limit - v_used, 0) END;
  END IF;

  RETURN jsonb_build_object(
    'capability_key', p_capability_key,
    'type', v_cap.type,
    'scope', v_cap.scope,
    'allowed', v_allowed,
    'value', v_value,
    'source', v_source,
    'plan_id', v_eff_plan_id,
    'subscription_status', v_eff_status,
    'in_grace', v_in_grace,
    'grace_until', v_sub.grace_until,
    'current_period_start', v_sub.current_period_start,
    'current_period_end', v_sub.current_period_end,
    'usage',
      CASE WHEN v_cap.type = 'quota'
        THEN jsonb_build_object(
          'used', v_used,
          'limit', v_limit,
          'remaining', v_remaining,
          'unlimited', v_limit = -1,
          'over_limit', v_limit <> -1 AND v_used > v_limit,
          'at_limit', v_limit <> -1 AND v_used >= v_limit,
          'period_start', v_period_start,
          'period_end', v_period_end
        )
        ELSE NULL
      END,
    'override', CASE WHEN v_override.id IS NOT NULL
      THEN jsonb_build_object(
        'id', v_override.id,
        'reason', v_override.reason,
        'expires_at', v_override.expires_at,
        'granted_at', v_override.granted_at
      )
      ELSE NULL
    END
  );
END;
$$;

COMMENT ON FUNCTION public.resolve_capability(uuid, text) IS
  'Single source of truth for entitlement resolution. Includes lazy period renewal and live row-count for lifetime quotas. Marked VOLATILE because it may advance subscription periods.';

-- ─── GRANTS for tenant-side RPCs ────────────────────────────────────────────

GRANT EXECUTE ON FUNCTION public.tenant_change_org_plan(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_set_branch_plan(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_clear_branch_plan(uuid, text) TO authenticated;
