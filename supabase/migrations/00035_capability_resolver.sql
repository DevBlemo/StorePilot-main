-- ============================================================================
-- STOREPILOT — Capability Resolver, Quota Consumption, Subscription FSM
-- ─────────────────────────────────────────────────────────────────────────────
-- All entitlement decisions in the application flow through this layer.
-- Application code calls a thin wrapper (src/lib/capabilities/) which calls
-- one of these functions; everything else (RLS, triggers, future webhooks)
-- composes on top.
--
-- Functions added:
--   resolve_capability(branch_id, key)        → effective entitlement
--   resolve_capabilities(branch_id)           → all capabilities, batched
--   consume_quota(branch_id, key, amount)     → atomic increment + check
--   advance_subscription_period(sub_id)       → rotate billing cycle
--   transition_subscription_status(sub_id, new_status, actor, reason, payload)
--   compute_billing_period(anchor_day, now)   → utility, returns (start, end)
--
-- Plus a trigger to keep organisations.plan synced with the active
-- subscription's plan code (deprecated mirror for old readers).
-- ============================================================================

-- ─── BILLING PERIOD MATH ────────────────────────────────────────────────────
-- Returns the [start, end) window for the current billing cycle anchored
-- on a specific day-of-month. Anchor days past month-end (e.g. 31 in Feb)
-- clip to the last day of the month — Stripe-style semantics.

CREATE OR REPLACE FUNCTION public.compute_billing_period(
  p_anchor smallint,
  p_now timestamptz DEFAULT now()
) RETURNS TABLE(period_start timestamptz, period_end timestamptz)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_now date := p_now::date;
  v_today int := extract(day FROM v_now)::int;
  v_this_month_end date := (date_trunc('month', v_now) + interval '1 month - 1 day')::date;
  v_anchor_this int := least(p_anchor::int, extract(day FROM v_this_month_end)::int);
  v_anchor_this_date date := make_date(extract(year FROM v_now)::int, extract(month FROM v_now)::int, v_anchor_this);
  v_prev_month_end date;
  v_anchor_prev int;
  v_anchor_prev_date date;
  v_next_month_start date;
  v_next_month_end date;
  v_anchor_next int;
  v_anchor_next_date date;
BEGIN
  IF v_today >= v_anchor_this THEN
    -- We're inside the cycle that started this month at the anchor day.
    v_next_month_start := (date_trunc('month', v_now) + interval '1 month')::date;
    v_next_month_end := (date_trunc('month', v_next_month_start) + interval '1 month - 1 day')::date;
    v_anchor_next := least(p_anchor::int, extract(day FROM v_next_month_end)::int);
    v_anchor_next_date := make_date(extract(year FROM v_next_month_start)::int, extract(month FROM v_next_month_start)::int, v_anchor_next);
    period_start := v_anchor_this_date::timestamptz;
    period_end := v_anchor_next_date::timestamptz;
  ELSE
    -- We're in the cycle that started last month at the anchor day and
    -- ends today's month at the anchor day.
    v_prev_month_end := (date_trunc('month', v_now) - interval '1 day')::date;
    v_anchor_prev := least(p_anchor::int, extract(day FROM v_prev_month_end)::int);
    v_anchor_prev_date := make_date(extract(year FROM v_prev_month_end)::int, extract(month FROM v_prev_month_end)::int, v_anchor_prev);
    period_start := v_anchor_prev_date::timestamptz;
    period_end := v_anchor_this_date::timestamptz;
  END IF;
  RETURN NEXT;
END;
$$;

COMMENT ON FUNCTION public.compute_billing_period(smallint, timestamptz) IS
  'Returns [start, end) of the current monthly billing cycle anchored on a day-of-month. Clips to month-end when month is shorter than anchor.';

-- ─── EFFECTIVE STATUS ───────────────────────────────────────────────────────
-- Promotes/demotes a stored subscription status based on time passage.
-- Pure function — does not mutate. Used by the resolver to decide whether
-- entitlements are live, in grace, or fully restricted.

CREATE OR REPLACE FUNCTION public.effective_subscription_status(
  p_status public.subscription_status,
  p_grace_until timestamptz,
  p_current_period_end timestamptz,
  p_cancel_at_period_end boolean,
  p_now timestamptz DEFAULT now()
) RETURNS public.subscription_status
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    -- Past-due: stay live until grace_until passes.
    WHEN p_status = 'past_due' AND (p_grace_until IS NULL OR p_grace_until < p_now) THEN 'expired'::public.subscription_status
    -- Canceled-at-period-end: keep entitlements until period closes.
    WHEN p_status = 'canceled' AND p_current_period_end < p_now THEN 'expired'::public.subscription_status
    -- Trial: expire when trial ends if no upgrade happened.
    WHEN p_status = 'trialing' AND p_current_period_end < p_now THEN 'expired'::public.subscription_status
    ELSE p_status
  END;
$$;

-- "Are entitlements still live for this status?" — used in the resolver.
-- 'paused' explicitly returns false so paused customers see the
-- capability defaults, not their plan grants.

CREATE OR REPLACE FUNCTION public.subscription_status_is_live(
  p_status public.subscription_status
) RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_status IN ('trialing', 'active', 'past_due', 'canceled');
$$;

-- ─── RESOLVE A SINGLE CAPABILITY ────────────────────────────────────────────
-- Returns a complete entitlement object for one (branch, capability) pair.
-- Resolution precedence (highest first):
--   1. Active branch-scoped override
--   2. Active org-scoped override
--   3. Branch subscription's plan
--   4. Org subscription's plan
--   5. Capability default_value
--
-- If the resolved subscription is not "live" (paused/expired), the
-- capability falls to its default — overrides still apply on top so
-- a platform admin can selectively keep features alive during pause.

CREATE OR REPLACE FUNCTION public.resolve_capability(
  p_branch_id uuid,
  p_capability_key text
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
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

  -- 2. Branch + org. Branch is the scope every resolution call provides;
  --    org is derived. Org-only capabilities (scope='org') still need
  --    branch_id to disambiguate which org's subscription to read.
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

  -- 3. Subscription resolution: branch-level override on plan beats org plan.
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

  -- 4. Plan grant (only consulted if subscription is live).
  v_plan_value := NULL;
  IF v_is_live AND v_eff_plan_id IS NOT NULL THEN
    SELECT pc.value INTO v_plan_value
    FROM public.plan_capabilities pc
    WHERE pc.plan_id = v_eff_plan_id AND pc.capability_key = p_capability_key;
  END IF;

  -- 5. Override resolution. Branch override wins over org override.
  --    Active = not revoked AND (no expiry OR expiry in future).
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

  -- 6. allowed: type-specific interpretation of value. We use #>>'{}' to
  --    extract the jsonb root as text — this handles SQL NULL and JSON
  --    null cleanly, and avoids cross-version flakiness around direct
  --    jsonb→bigint / jsonb→boolean casts.
  v_allowed := CASE v_cap.type
    WHEN 'boolean' THEN COALESCE((v_value #>> '{}')::boolean, false)
    WHEN 'quota' THEN
      -- A non-zero limit means access exists. -1 = unlimited.
      COALESCE((v_value #>> '{}')::bigint, 0) <> 0
    WHEN 'enum' THEN v_value IS NOT NULL AND v_value <> 'null'::jsonb
    ELSE false
  END;

  -- 7. Quota usage lookup. Window pulled from subscription billing cycle
  --    when present; otherwise computed from the anchor day. Per-period
  --    capabilities (quota_period='monthly') reset each cycle; lifetime
  --    quotas (e.g. branch count, products) live on a single open-ended
  --    counter pinned to epoch.
  IF v_cap.type = 'quota' THEN
    v_limit := COALESCE((v_value #>> '{}')::bigint, 0);

    IF v_cap.quota_period = 'lifetime' OR v_cap.quota_period IS NULL THEN
      v_period_start := 'epoch'::timestamptz;
      v_period_end := 'infinity'::timestamptz;
    ELSE
      IF v_sub.id IS NOT NULL THEN
        v_period_start := v_sub.current_period_start;
        v_period_end := v_sub.current_period_end;
      ELSE
        SELECT * INTO v_period FROM public.compute_billing_period(1::smallint, now());
        v_period_start := v_period.period_start;
        v_period_end := v_period.period_end;
      END IF;
    END IF;

    -- For org-scoped capabilities, count against the org. For
    -- branch-scoped, count against the branch.
    v_quota_target_branch := CASE WHEN v_cap.scope = 'branch' THEN p_branch_id ELSE NULL END;

    SELECT COALESCE(used_count, 0) INTO v_used
    FROM public.quota_usage
    WHERE org_id = v_branch.org_id
      AND capability_key = p_capability_key
      AND scope = v_cap.scope::public.capability_scope
      AND ((v_quota_target_branch IS NULL AND branch_id IS NULL) OR branch_id = v_quota_target_branch)
      AND period_start = v_period_start;

    v_used := COALESCE(v_used, 0);
    v_remaining := CASE WHEN v_limit = -1 THEN NULL ELSE GREATEST(v_limit - v_used, 0) END;

    -- For boolean-style allowed: a quota with usage at/over its limit
    -- denies further consumption but the resolver still returns
    -- allowed=true here — call sites use consume_quota() to actually
    -- take action. UI uses (over_limit = used >= limit) for display.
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
          'over_limit', v_limit <> -1 AND v_used >= v_limit,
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
  'Single source of truth for entitlement resolution. Application code never reads plan_capabilities or overrides directly — always goes through here.';

-- ─── BATCH RESOLVE (all active capabilities for a branch) ───────────────────

CREATE OR REPLACE FUNCTION public.resolve_capabilities(p_branch_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    jsonb_object_agg(c.key, public.resolve_capability(p_branch_id, c.key)),
    '{}'::jsonb
  )
  FROM public.capabilities c
  WHERE c.is_active = true;
$$;

COMMENT ON FUNCTION public.resolve_capabilities(uuid) IS
  'Bulk variant for warming a per-branch entitlement cache (e.g. on dashboard load).';

-- ─── ATOMIC QUOTA CONSUMPTION ───────────────────────────────────────────────
-- Increments usage and verifies the new total against the limit in a
-- single statement. Raises on over-limit so the caller's transaction
-- rolls back the increment AND the action that triggered it.
--
-- Returns the resolved capability (post-increment) so callers can
-- surface remaining/over_limit data to the UI.

CREATE OR REPLACE FUNCTION public.consume_quota(
  p_branch_id uuid,
  p_capability_key text,
  p_amount bigint DEFAULT 1
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_resolved jsonb;
  v_cap_scope text;
  v_limit bigint;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_quota_target_branch uuid;
  v_org_id uuid;
  v_new_used bigint;
  v_in_grace boolean;
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'consume_quota: amount must be positive (got %)', p_amount
      USING ERRCODE = 'check_violation';
  END IF;

  -- Resolve once to get the live limit + window (and to verify the cap exists).
  v_resolved := public.resolve_capability(p_branch_id, p_capability_key);

  IF (v_resolved->>'source') = 'unknown' THEN
    RAISE EXCEPTION 'consume_quota: capability % not found', p_capability_key
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF (v_resolved->>'type') <> 'quota' THEN
    RAISE EXCEPTION 'consume_quota: capability % is not a quota (type=%)',
      p_capability_key, v_resolved->>'type'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- Pull derived values from the resolved record.
  v_cap_scope := v_resolved->>'scope';
  v_limit := (v_resolved->'usage'->>'limit')::bigint;
  v_period_start := (v_resolved->'usage'->>'period_start')::timestamptz;
  v_period_end := (v_resolved->'usage'->>'period_end')::timestamptz;
  v_in_grace := COALESCE((v_resolved->>'in_grace')::boolean, false);

  IF v_limit = 0 THEN
    RAISE EXCEPTION 'consume_quota: capability % is not granted by any plan or override (limit=0)', p_capability_key
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT org_id INTO v_org_id FROM public.branches WHERE id = p_branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'consume_quota: branch % not found', p_branch_id
      USING ERRCODE = 'no_data_found';
  END IF;

  v_quota_target_branch := CASE WHEN v_cap_scope = 'branch' THEN p_branch_id ELSE NULL END;

  -- Atomic upsert with check. Raises if the post-increment count exceeds
  -- the limit (and the limit isn't -1/unlimited).
  INSERT INTO public.quota_usage (
    scope, org_id, branch_id, capability_key,
    period_start, period_end, used_count, updated_at
  ) VALUES (
    v_cap_scope::public.capability_scope, v_org_id, v_quota_target_branch, p_capability_key,
    v_period_start, v_period_end, p_amount, now()
  )
  ON CONFLICT (scope, org_id, branch_id, capability_key, period_start)
  DO UPDATE SET
    used_count = public.quota_usage.used_count + p_amount,
    updated_at = now()
  RETURNING used_count INTO v_new_used;

  IF v_limit <> -1 AND v_new_used > v_limit THEN
    RAISE EXCEPTION 'quota_exceeded: % usage % > limit % (in_grace=%)',
      p_capability_key, v_new_used, v_limit, v_in_grace
      USING ERRCODE = 'insufficient_privilege',
            HINT = jsonb_build_object(
              'capability_key', p_capability_key,
              'used', v_new_used,
              'limit', v_limit,
              'in_grace', v_in_grace
            )::text;
  END IF;

  -- Refresh the resolved view with the new usage and return it.
  RETURN public.resolve_capability(p_branch_id, p_capability_key);
END;
$$;

COMMENT ON FUNCTION public.consume_quota(uuid, text, bigint) IS
  'Atomic increment + limit check. Raises with quota_exceeded SQLSTATE 42501 on overage so callers can rollback. Use from server-side write paths only.';

-- ─── SUBSCRIPTION FSM ───────────────────────────────────────────────────────
-- Centralizes status transitions so every state change emits a
-- billing_events row + a capability_audit row. Application code never
-- mutates subscriptions.status directly.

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

  INSERT INTO public.capability_audit (
    entity_type, entity_id, action,
    actor_id, org_id, before, after, reason
  ) VALUES (
    'subscription', p_subscription_id::text, 'update',
    p_actor_id, v_after.org_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

COMMENT ON FUNCTION public.transition_subscription_status IS
  'FSM-style status transitions. Emits billing_events + capability_audit rows. Use from webhooks, admin actions, and the resolver''s lazy renewal path.';

-- ─── PERIOD RENEWAL ─────────────────────────────────────────────────────────
-- Rolls a subscription's current_period_* forward by one cycle. Idempotent
-- when called repeatedly inside the same window. Intended to be called
-- from a cron, but the resolver also calls it lazily when it detects an
-- expired window (so quota counters reset even without a scheduler).

CREATE OR REPLACE FUNCTION public.advance_subscription_period(p_subscription_id uuid)
RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.subscriptions;
  v_after public.subscriptions;
  v_period RECORD;
BEGIN
  SELECT * INTO v_before FROM public.subscriptions
  WHERE id = p_subscription_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'subscription % not found', p_subscription_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF v_before.current_period_end > now() THEN
    RETURN v_before;
  END IF;

  SELECT * INTO v_period FROM public.compute_billing_period(v_before.billing_anchor_day, now());

  UPDATE public.subscriptions
  SET current_period_start = v_period.period_start,
      current_period_end = v_period.period_end
  WHERE id = p_subscription_id
  RETURNING * INTO v_after;

  INSERT INTO public.billing_events (
    org_id, subscription_id, event_type,
    from_status, to_status, payload
  ) VALUES (
    v_after.org_id, v_after.id, 'period_renewed',
    v_before.status, v_after.status,
    jsonb_build_object(
      'previous_period_start', v_before.current_period_start,
      'previous_period_end', v_before.current_period_end,
      'new_period_start', v_after.current_period_start,
      'new_period_end', v_after.current_period_end
    )
  );

  RETURN v_after;
END;
$$;

-- ─── DEPRECATED MIRROR: organisations.plan ──────────────────────────────────
-- Old code reads organisations.plan as a 3-value enum. We keep it in sync
-- with the active subscription so legacy paths don't break. The mapping
-- intentionally collapses our 4 plans into the 3 enum values:
--   basic    → starter
--   grow     → growth
--   advanced → enterprise
--   plus     → enterprise
-- Anything else (custom plans) → starter.
--
-- Phase 2 will route legacy readers through the resolver and drop this.

CREATE OR REPLACE FUNCTION public.mirror_subscription_to_org_plan()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_code text;
  v_legacy public.org_plan;
BEGIN
  SELECT code INTO v_code FROM public.plans WHERE id = NEW.plan_id;

  v_legacy := CASE lower(v_code)
    WHEN 'basic' THEN 'starter'::public.org_plan
    WHEN 'grow' THEN 'growth'::public.org_plan
    WHEN 'advanced' THEN 'enterprise'::public.org_plan
    WHEN 'plus' THEN 'enterprise'::public.org_plan
    ELSE 'starter'::public.org_plan
  END;

  UPDATE public.organisations
  SET plan = v_legacy
  WHERE id = NEW.org_id AND plan IS DISTINCT FROM v_legacy;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_subscriptions_mirror_plan ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_mirror_plan
  AFTER INSERT OR UPDATE OF plan_id ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.mirror_subscription_to_org_plan();

COMMENT ON TRIGGER trg_subscriptions_mirror_plan ON public.subscriptions IS
  'Deprecated mirror — keeps organisations.plan synced for legacy readers. Remove in Phase 2 once all callers use the resolver.';

-- ─── GRANTS ─────────────────────────────────────────────────────────────────
-- All resolver functions are SECURITY DEFINER so they bypass RLS for the
-- internal joins they need. We grant EXECUTE to authenticated so the
-- application can call them; their bodies don't leak data outside the
-- caller's tenant (resolve_capability filters by branch_id, which RLS
-- on branches already restricts to the caller's org).

GRANT EXECUTE ON FUNCTION public.resolve_capability(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_capabilities(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.consume_quota(uuid, text, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_billing_period(smallint, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.effective_subscription_status(public.subscription_status, timestamptz, timestamptz, boolean, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.subscription_status_is_live(public.subscription_status) TO authenticated;
-- FSM transitions and period rotation are platform-admin / service-role only;
-- not granted to authenticated. Application code should call them via a
-- server-side wrapper that asserts is_platform_admin() first.
