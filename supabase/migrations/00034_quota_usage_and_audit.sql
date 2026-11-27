-- ============================================================================
-- STOREPILOT — Quota Usage Tracking & Audit Logs
-- ─────────────────────────────────────────────────────────────────────────────
-- Tracks consumption of quota-typed capabilities (invoices/month, products,
-- API requests, etc.) against the org's billing-cycle window, and records
-- every capability/plan/subscription change for auditability.
--
-- quota_usage rotates on the org's billing anchor (set in subscriptions),
-- not the calendar month — see docs in 00033 and the resolver in 00035.
-- ============================================================================

-- ─── QUOTA USAGE ────────────────────────────────────────────────────────────
-- One counter row per (scope, target, capability, period_start). Updated
-- atomically by consume_quota() in 00035 — never written directly by
-- application code.

CREATE TABLE IF NOT EXISTS public.quota_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope public.capability_scope NOT NULL,
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE CASCADE,
  capability_key text NOT NULL REFERENCES public.capabilities(key) ON DELETE CASCADE,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  used_count bigint NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quota_usage_scope_target CHECK (
    (scope = 'branch' AND branch_id IS NOT NULL) OR
    (scope = 'org' AND branch_id IS NULL)
  ),
  -- NULLS NOT DISTINCT (PG15+) so two org-scope counters with NULL branch_id
  -- collide on conflict — ON CONFLICT in consume_quota relies on this.
  CONSTRAINT quota_usage_period_uq UNIQUE NULLS NOT DISTINCT
    (scope, org_id, branch_id, capability_key, period_start)
);

-- Lookup index used by the resolver — most queries are "what's my usage
-- for this capability right now?" so we want the partial index on the
-- current period.
CREATE INDEX IF NOT EXISTS idx_quota_usage_lookup
  ON public.quota_usage(org_id, capability_key, period_end DESC);

CREATE INDEX IF NOT EXISTS idx_quota_usage_branch
  ON public.quota_usage(branch_id, capability_key, period_end DESC)
  WHERE branch_id IS NOT NULL;

COMMENT ON TABLE public.quota_usage IS
  'Per-period counters for quota capabilities. Rotated by billing anchor day, not calendar month. Mutated only via consume_quota() (added in 00035).';

-- ─── BILLING EVENTS ─────────────────────────────────────────────────────────
-- Append-only event log for the subscription state machine. Every status
-- transition, plan change, trial event, and payment outcome lands here.
-- Drives the admin "billing history" UI and acts as the source of truth
-- for reconciliation when payment provider webhooks arrive.

CREATE TABLE IF NOT EXISTS public.billing_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  -- Free-form event type so future provider integrations can extend
  -- without schema changes. Common values:
  --   'subscription_created', 'trial_started', 'trial_expired',
  --   'plan_changed', 'upgraded', 'downgraded', 'paused', 'resumed',
  --   'canceled', 'cancellation_revoked', 'payment_succeeded',
  --   'payment_failed', 'grace_started', 'grace_expired',
  --   'period_renewed', 'branch_plan_changed'
  event_type text NOT NULL,
  from_plan_id uuid REFERENCES public.plans(id) ON DELETE SET NULL,
  to_plan_id uuid REFERENCES public.plans(id) ON DELETE SET NULL,
  from_status public.subscription_status,
  to_status public.subscription_status,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_billing_events_org_time
  ON public.billing_events(org_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_billing_events_subscription
  ON public.billing_events(subscription_id, occurred_at DESC)
  WHERE subscription_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_billing_events_type
  ON public.billing_events(event_type, occurred_at DESC);

COMMENT ON TABLE public.billing_events IS
  'Append-only audit log of subscription lifecycle. Inserted by state-machine functions in 00035; never updated.';

-- ─── CAPABILITY AUDIT ───────────────────────────────────────────────────────
-- Generic audit for capability/plan/override admin actions. Anything that
-- changes effective entitlements should land here so the admin UI can
-- answer "who changed X, when, and why" without spelunking server logs.

CREATE TABLE IF NOT EXISTS public.capability_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- e.g. 'capability', 'plan', 'plan_capability', 'override',
  --      'subscription', 'branch_subscription'
  entity_type text NOT NULL,
  entity_id text NOT NULL,                    -- text so we can store composite/pk-style ids
  action text NOT NULL,                       -- 'create', 'update', 'delete', 'grant', 'revoke'
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  -- Optional org scoping. NULL for platform-level catalog edits (capabilities,
  -- plans). Set for tenant-scoped edits (subscription change, override).
  org_id uuid REFERENCES public.organisations(id) ON DELETE CASCADE,
  before jsonb,
  after jsonb,
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_capability_audit_entity
  ON public.capability_audit(entity_type, entity_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_capability_audit_org_time
  ON public.capability_audit(org_id, occurred_at DESC)
  WHERE org_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_capability_audit_actor
  ON public.capability_audit(actor_id, occurred_at DESC)
  WHERE actor_id IS NOT NULL;

COMMENT ON TABLE public.capability_audit IS
  'Append-only audit of catalog/plan/override changes. Written by triggers + state-machine functions; never updated.';

-- ─── ROW LEVEL SECURITY ─────────────────────────────────────────────────────

ALTER TABLE public.quota_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capability_audit ENABLE ROW LEVEL SECURITY;

-- quota_usage: tenant reads its own; only platform admins or SECURITY
-- DEFINER funcs write (consume_quota in 00035).
DROP POLICY IF EXISTS quota_usage_tenant_read ON public.quota_usage;
CREATE POLICY quota_usage_tenant_read ON public.quota_usage
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id() OR public.is_platform_admin());

DROP POLICY IF EXISTS quota_usage_admin_write ON public.quota_usage;
CREATE POLICY quota_usage_admin_write ON public.quota_usage
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- billing_events: tenant reads its own. Writes through state-machine
-- functions (SECURITY DEFINER) — no direct write policy for tenants.
DROP POLICY IF EXISTS billing_events_tenant_read ON public.billing_events;
CREATE POLICY billing_events_tenant_read ON public.billing_events
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id() OR public.is_platform_admin());

DROP POLICY IF EXISTS billing_events_admin_write ON public.billing_events;
CREATE POLICY billing_events_admin_write ON public.billing_events
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- capability_audit: tenants see their own org-scoped rows; platform-level
-- catalog changes (org_id IS NULL) are admin-only.
DROP POLICY IF EXISTS capability_audit_tenant_read ON public.capability_audit;
CREATE POLICY capability_audit_tenant_read ON public.capability_audit
  FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (org_id IS NOT NULL AND org_id = public.get_tenant_id())
  );

DROP POLICY IF EXISTS capability_audit_admin_write ON public.capability_audit;
CREATE POLICY capability_audit_admin_write ON public.capability_audit
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());
