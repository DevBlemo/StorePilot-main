-- ============================================================================
-- STOREPILOT — Subscriptions, Branch Overrides, Platform Admins
-- ─────────────────────────────────────────────────────────────────────────────
-- Builds on 00032 (capability catalog). Introduces:
--
--   subscriptions          — one row per organisation, points at a plan,
--                            holds billing-cycle anchor + lifecycle status.
--   branch_subscriptions   — sparse override: only present when a branch
--                            is on a different plan than its org.
--   capability_overrides   — platform-admin grants/denies that override
--                            both plan and branch_subscription resolution
--                            for a single capability. Auditable, expirable.
--   platform_admins        — the developer (me) and any future staff with
--                            cross-tenant control. Decoupled from tenant
--                            roles — a customer can never grant this.
--
-- Tenant isolation is preserved via existing get_tenant_id() RLS pattern.
-- Platform-admin operations bypass tenant isolation through the
-- is_platform_admin() helper introduced here.
-- ============================================================================

-- ─── ENUMS ──────────────────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE public.subscription_status AS ENUM (
    'trialing',     -- in trial window
    'active',       -- paid and current
    'past_due',     -- payment failed, in grace_until window
    'paused',       -- explicitly paused (e.g. seasonal customer)
    'canceled',     -- canceled at period end; entitlements remain until current_period_end
    'expired'       -- past grace, fully restricted
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.capability_scope AS ENUM ('org', 'branch');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─── PLATFORM ADMINS ────────────────────────────────────────────────────────
-- Cross-tenant operators (the developer + future staff). Never granted
-- through tenant-side admin UI — managed by inserting rows directly.
-- The `super_admin` role inside custom_roles is a *tenant* role and
-- intentionally distinct from this concept.

CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  notes text
);

COMMENT ON TABLE public.platform_admins IS
  'Cross-tenant operators with full read/write across orgs. Decoupled from tenant roles. Manage via direct SQL or service-role-only admin tooling.';

-- is_platform_admin() — the gate every cross-tenant write check uses.
-- Stable + LANGUAGE sql so it inlines into RLS expressions cleanly.

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()
  );
$$;

COMMENT ON FUNCTION public.is_platform_admin() IS
  'True if auth.uid() is in platform_admins. SECURITY DEFINER so RLS on platform_admins itself doesn''t shadow lookups.';

-- platform_admins itself is locked down — only the function above reads it
-- (via SECURITY DEFINER). No tenant-side reads, no tenant-side writes.

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_admins_self ON public.platform_admins;
CREATE POLICY platform_admins_self ON public.platform_admins
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS platform_admins_admin_all ON public.platform_admins;
CREATE POLICY platform_admins_admin_all ON public.platform_admins
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- ─── BACKFILL CATALOG WRITE POLICIES (from 00032) ───────────────────────────
-- 00032 created capability/plan tables with read-only policies. Now that
-- is_platform_admin() exists, layer write policies on top.

DROP POLICY IF EXISTS capabilities_admin_write ON public.capabilities;
CREATE POLICY capabilities_admin_write ON public.capabilities
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS capability_enum_values_admin_write ON public.capability_enum_values;
CREATE POLICY capability_enum_values_admin_write ON public.capability_enum_values
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS plans_admin_write ON public.plans;
CREATE POLICY plans_admin_write ON public.plans
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS plan_capabilities_admin_write ON public.plan_capabilities;
CREATE POLICY plan_capabilities_admin_write ON public.plan_capabilities
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- ─── ORG-LEVEL SUBSCRIPTIONS ────────────────────────────────────────────────
-- One row per organisation (UNIQUE on org_id). Holds the canonical plan
-- and lifecycle state. billing_anchor_day drives quota period rotation —
-- if a customer subscribed on the 17th, all monthly quotas reset on the
-- 17th, not on calendar month boundaries.

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL UNIQUE REFERENCES public.organisations(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.plans(id) ON DELETE RESTRICT,
  status public.subscription_status NOT NULL DEFAULT 'active',
  -- Trial window. trial_end NULL = no trial.
  trial_start timestamptz,
  trial_end timestamptz,
  -- Current billing cycle. Quota usage rows pin to this window.
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz NOT NULL,
  -- 1..31. Months shorter than the anchor day clip to month-end.
  billing_anchor_day smallint NOT NULL DEFAULT 1
    CHECK (billing_anchor_day BETWEEN 1 AND 31),
  -- Cancel-at-period-end pattern: keep entitlements alive until period
  -- ends, then transition to expired. canceled_at = when the user clicked
  -- cancel (or the platform admin canceled them).
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  canceled_at timestamptz,
  -- Past-due grace window. While now() < grace_until and status='past_due',
  -- entitlements stay live but the resolver flags in_grace=true so UI can
  -- nag. After grace_until, status flips to expired (state machine in 00035).
  grace_until timestamptz,
  -- Free-form for provider IDs once we wire Paystack/Stripe/etc.
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_plan
  ON public.subscriptions(plan_id);

CREATE INDEX IF NOT EXISTS idx_subscriptions_status_period
  ON public.subscriptions(status, current_period_end);

COMMENT ON TABLE public.subscriptions IS
  'Org-level subscription state. UNIQUE(org_id) — every org has at most one. Status drives effective entitlements via the resolver.';

-- ─── BRANCH-LEVEL OVERRIDES ─────────────────────────────────────────────────
-- Sparse: a row exists ONLY when a branch is on a different plan than its
-- org. Default behaviour (no row) = inherit org plan. This keeps branch
-- counts cheap and lets us cascade plan changes without touching branches.

CREATE TABLE IF NOT EXISTS public.branch_subscriptions (
  branch_id uuid PRIMARY KEY REFERENCES public.branches(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.plans(id) ON DELETE RESTRICT,
  status public.subscription_status NOT NULL DEFAULT 'active',
  -- Branches piggyback on the org's billing cycle for quota windows by
  -- default. metadata.billing_anchor_day can override per branch if a
  -- future requirement demands it.
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_branch_subscriptions_org
  ON public.branch_subscriptions(org_id);

CREATE INDEX IF NOT EXISTS idx_branch_subscriptions_plan
  ON public.branch_subscriptions(plan_id);

COMMENT ON TABLE public.branch_subscriptions IS
  'Sparse table — present only when a branch deviates from its org''s plan. Absence = inherit org subscription.';

-- ─── CAPABILITY OVERRIDES ───────────────────────────────────────────────────
-- Platform-admin grants that sit *above* plan resolution. Intended uses:
--   - Comp a capability for a key customer ("turn on forecasting.ai for
--     Branch B even though they're on Grow")
--   - Bump a quota for a single org/branch
--   - Run beta access cohorts
--   - Apply temporary promotions
--
-- Overrides can also explicitly REVOKE (set value to false / 0). The
-- resolver always prefers an override over the plan when one is active.
-- Branch overrides win over org overrides.

CREATE TABLE IF NOT EXISTS public.capability_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope public.capability_scope NOT NULL,
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE CASCADE,
  capability_key text NOT NULL REFERENCES public.capabilities(key) ON DELETE CASCADE,
  value jsonb NOT NULL,
  reason text NOT NULL,
  granted_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT capability_override_scope_target CHECK (
    (scope = 'branch' AND branch_id IS NOT NULL) OR
    (scope = 'org' AND branch_id IS NULL)
  )
);

-- Lookup index used by the resolver. Partial — only active rows.
CREATE INDEX IF NOT EXISTS idx_capability_overrides_org_active
  ON public.capability_overrides(org_id, capability_key)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_capability_overrides_branch_active
  ON public.capability_overrides(branch_id, capability_key)
  WHERE revoked_at IS NULL AND branch_id IS NOT NULL;

COMMENT ON TABLE public.capability_overrides IS
  'Platform-admin grants/denials. Highest precedence in the resolver. Always traceable: granted_by + reason are required.';

-- ─── UPDATED_AT TRIGGERS ────────────────────────────────────────────────────

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at
  BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_branch_subscriptions_updated_at ON public.branch_subscriptions;
CREATE TRIGGER trg_branch_subscriptions_updated_at
  BEFORE UPDATE ON public.branch_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ─── ROW LEVEL SECURITY ─────────────────────────────────────────────────────
-- Tenant pattern: customers see their own subscription/branch_subscription
-- and overrides applied to them. Writes go through platform admins or
-- through SECURITY DEFINER state-machine functions added in 00035.

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branch_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capability_overrides ENABLE ROW LEVEL SECURITY;

-- subscriptions: read own org, write platform admins only.
DROP POLICY IF EXISTS subscriptions_tenant_read ON public.subscriptions;
CREATE POLICY subscriptions_tenant_read ON public.subscriptions
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id() OR public.is_platform_admin());

DROP POLICY IF EXISTS subscriptions_admin_write ON public.subscriptions;
CREATE POLICY subscriptions_admin_write ON public.subscriptions
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- branch_subscriptions: read own org, write platform admins only.
DROP POLICY IF EXISTS branch_subscriptions_tenant_read ON public.branch_subscriptions;
CREATE POLICY branch_subscriptions_tenant_read ON public.branch_subscriptions
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id() OR public.is_platform_admin());

DROP POLICY IF EXISTS branch_subscriptions_admin_write ON public.branch_subscriptions;
CREATE POLICY branch_subscriptions_admin_write ON public.branch_subscriptions
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- capability_overrides: customers can SEE overrides applied to them so the
-- billing/usage UI can render "extra capability granted by support" badges.
-- Only platform admins can write.
DROP POLICY IF EXISTS capability_overrides_tenant_read ON public.capability_overrides;
CREATE POLICY capability_overrides_tenant_read ON public.capability_overrides
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id() OR public.is_platform_admin());

DROP POLICY IF EXISTS capability_overrides_admin_write ON public.capability_overrides;
CREATE POLICY capability_overrides_admin_write ON public.capability_overrides
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());
