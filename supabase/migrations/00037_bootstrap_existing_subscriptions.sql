-- ============================================================================
-- STOREPILOT — Bootstrap Subscriptions for Existing Organisations
-- ─────────────────────────────────────────────────────────────────────────────
-- Every org table row that pre-dated 00033 needs a subscription row so the
-- resolver has something to read. Mapping from the legacy `organisations.plan`
-- enum:
--
--   starter    → basic
--   growth     → grow
--   enterprise → plus     (preserve top tier — don't accidentally downgrade
--                          paying enterprise customers to "advanced")
--
-- billing_anchor_day uses the org's created_at day-of-month (clipped to 28
-- so every month covers it). current_period_* is computed via the resolver
-- helper. Everything is idempotent — re-running this migration on top of
-- already-bootstrapped data is a no-op.
-- ============================================================================

WITH plan_lookup AS (
  SELECT
    (SELECT id FROM public.plans WHERE code = 'basic')    AS basic_id,
    (SELECT id FROM public.plans WHERE code = 'grow')     AS grow_id,
    (SELECT id FROM public.plans WHERE code = 'advanced') AS advanced_id,
    (SELECT id FROM public.plans WHERE code = 'plus')     AS plus_id
),
candidate_orgs AS (
  SELECT
    o.id AS org_id,
    o.created_at,
    LEAST(28, GREATEST(1, EXTRACT(DAY FROM o.created_at)::int))::smallint AS anchor_day,
    CASE o.plan
      WHEN 'starter'    THEN (SELECT basic_id    FROM plan_lookup)
      WHEN 'growth'     THEN (SELECT grow_id     FROM plan_lookup)
      WHEN 'enterprise' THEN (SELECT plus_id     FROM plan_lookup)
      ELSE                   (SELECT basic_id    FROM plan_lookup)
    END AS target_plan_id
  FROM public.organisations o
  WHERE NOT EXISTS (
    SELECT 1 FROM public.subscriptions s WHERE s.org_id = o.id
  )
),
period_each AS (
  SELECT
    co.org_id,
    co.anchor_day,
    co.target_plan_id,
    p.period_start,
    p.period_end
  FROM candidate_orgs co,
       LATERAL public.compute_billing_period(co.anchor_day, now()) AS p
)
INSERT INTO public.subscriptions (
  org_id, plan_id, status,
  current_period_start, current_period_end,
  billing_anchor_day,
  metadata
)
SELECT
  org_id,
  target_plan_id,
  'active'::public.subscription_status,
  period_start,
  period_end,
  anchor_day,
  jsonb_build_object('bootstrapped_from_legacy_plan', true)
FROM period_each
ON CONFLICT (org_id) DO NOTHING;

-- Emit a billing_event for each bootstrapped subscription so the audit
-- trail starts cleanly. We do this in a separate INSERT keyed off the
-- metadata flag we just set.

INSERT INTO public.billing_events (
  org_id, subscription_id, event_type,
  to_plan_id, to_status, payload
)
SELECT
  s.org_id, s.id, 'subscription_created',
  s.plan_id, s.status,
  jsonb_build_object(
    'source', 'migration_00037_bootstrap',
    'legacy_plan', o.plan
  )
FROM public.subscriptions s
JOIN public.organisations o ON o.id = s.org_id
WHERE (s.metadata->>'bootstrapped_from_legacy_plan')::boolean = true
  AND NOT EXISTS (
    SELECT 1 FROM public.billing_events be
    WHERE be.subscription_id = s.id
      AND be.event_type = 'subscription_created'
  );
