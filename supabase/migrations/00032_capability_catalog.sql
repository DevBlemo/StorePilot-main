-- ============================================================================
-- STOREPILOT — Capability Catalog Foundation
-- ─────────────────────────────────────────────────────────────────────────────
-- Introduces the capability/plan model that supersedes the hardcoded
-- `organisations.plan` enum + `organisations.features` jsonb. Plan names
-- (Basic, Grow, Advanced, Plus) become labels for bundles of atomic
-- capabilities. Adding/moving capabilities, launching betas, or running
-- promotions becomes a data change — no code/redeploy required.
--
-- Tables introduced here:
--   capabilities             — atomic catalog (key, type, default)
--   capability_enum_values   — allowed values for enum-typed capabilities
--   plans                    — plan presets (basic/grow/advanced/plus + future)
--   plan_capabilities        — what each plan grants (value per capability)
--
-- Subscriptions, overrides, usage and resolver functions are added in
-- subsequent migrations (00033–00035). This migration is structural only —
-- it does not seed any capabilities or plans.
-- ============================================================================

-- ─── ENUMS ──────────────────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE public.capability_type AS ENUM ('boolean', 'quota', 'enum');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.quota_period AS ENUM ('lifetime', 'monthly', 'daily');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─── CAPABILITIES ───────────────────────────────────────────────────────────
-- Source-of-truth catalog. Adding a row here makes a capability resolvable
-- platform-wide; removing one is a destructive event (cascades into plans
-- and overrides). The `key` is a stable string identifier used everywhere
-- in code; treat it like an API contract.

CREATE TABLE IF NOT EXISTS public.capabilities (
  key text PRIMARY KEY,
  label text NOT NULL,
  description text,
  type public.capability_type NOT NULL,
  category text,
  -- Returned when no plan, no override, and no branch sub grants it.
  -- For booleans: false. For quotas: 0 (or -1 for "free unlimited"). For enums: lowest tier.
  default_value jsonb NOT NULL DEFAULT 'false'::jsonb,
  -- Quota-only knobs. NULL for non-quota capabilities.
  quota_period public.quota_period,
  quota_unit text,                                  -- e.g. "invoices", "products", "requests"
  -- Where the capability is enforced. 'org' = subscription-level limit
  -- (counted across all branches). 'branch' = per-branch limit.
  scope text NOT NULL DEFAULT 'org' CHECK (scope IN ('org', 'branch')),
  is_active boolean NOT NULL DEFAULT true,
  is_beta boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_capabilities_category
  ON public.capabilities(category) WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_capabilities_type
  ON public.capabilities(type) WHERE is_active = true;

COMMENT ON TABLE public.capabilities IS
  'Atomic capability catalog. Plans grant subsets of these; resolver collapses (plan ⊕ override ⊕ default) into a single answer.';
COMMENT ON COLUMN public.capabilities.key IS
  'Stable identifier used in code (e.g. invoicing.whatsapp_send). Treat as API contract — do not rename without a migration.';
COMMENT ON COLUMN public.capabilities.scope IS
  'Whether the capability is enforced per-org (default) or per-branch. Drives where quota_usage rows live.';

-- ─── ENUM VALUE WHITELIST ───────────────────────────────────────────────────
-- For enum-typed capabilities (e.g. support.tier, api.access), enumerates
-- the legal values plus an ordering rank used for "higher tier wins"
-- comparisons during override merging.

CREATE TABLE IF NOT EXISTS public.capability_enum_values (
  capability_key text NOT NULL REFERENCES public.capabilities(key) ON DELETE CASCADE,
  value text NOT NULL,
  label text NOT NULL,
  rank int NOT NULL DEFAULT 0,
  PRIMARY KEY (capability_key, value)
);

COMMENT ON TABLE public.capability_enum_values IS
  'Legal values for enum-typed capabilities, ordered by rank (higher = more permissive).';

-- ─── PLANS ──────────────────────────────────────────────────────────────────
-- Plan presets visible to customers (Basic, Grow, Advanced, Plus). Pricing
-- is informational here — the billing surface (Paystack/Stripe/etc.) is
-- wired in a later phase; this column lets the upgrade UI render prices
-- without joining a payment provider.

CREATE TABLE IF NOT EXISTS public.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,                        -- 'basic' | 'grow' | 'advanced' | 'plus' | future
  label text NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  is_public boolean NOT NULL DEFAULT true,          -- shown in upgrade pickers
  sort_order int NOT NULL DEFAULT 0,
  monthly_price_cents bigint,                       -- nullable (custom plans, comped, etc.)
  yearly_price_cents bigint,
  currency text NOT NULL DEFAULT 'GHS',
  trial_days int NOT NULL DEFAULT 0 CHECK (trial_days >= 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,      -- icons, marketing copy, perks, etc.
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plans_active_public
  ON public.plans(sort_order) WHERE is_active = true AND is_public = true;

COMMENT ON TABLE public.plans IS
  'Customer-facing plan bundles. Plan names are labels — all entitlements live in plan_capabilities.';

-- ─── PLAN ↔ CAPABILITY MATRIX ───────────────────────────────────────────────
-- The actual entitlements. value is jsonb so the same row can hold:
--   true / false        (boolean caps)
--   123 or -1           (quota caps; -1 = unlimited)
--   "phone"             (enum caps)

CREATE TABLE IF NOT EXISTS public.plan_capabilities (
  plan_id uuid NOT NULL REFERENCES public.plans(id) ON DELETE CASCADE,
  capability_key text NOT NULL REFERENCES public.capabilities(key) ON DELETE CASCADE,
  value jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (plan_id, capability_key)
);

CREATE INDEX IF NOT EXISTS idx_plan_capabilities_capability
  ON public.plan_capabilities(capability_key);

COMMENT ON TABLE public.plan_capabilities IS
  'Per-plan capability values. Missing row = capability not granted (resolver falls back to capabilities.default_value).';

-- ─── UPDATED_AT TRIGGERS ────────────────────────────────────────────────────
-- Reuses the platform-wide handle_updated_at() defined in 00001_foundation.

DROP TRIGGER IF EXISTS trg_capabilities_updated_at ON public.capabilities;
CREATE TRIGGER trg_capabilities_updated_at
  BEFORE UPDATE ON public.capabilities
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_plans_updated_at ON public.plans;
CREATE TRIGGER trg_plans_updated_at
  BEFORE UPDATE ON public.plans
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_plan_capabilities_updated_at ON public.plan_capabilities;
CREATE TRIGGER trg_plan_capabilities_updated_at
  BEFORE UPDATE ON public.plan_capabilities
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ─── ROW LEVEL SECURITY ─────────────────────────────────────────────────────
-- Catalog tables are platform-global, not tenant-scoped:
--   - SELECT: any authenticated user (so the upgrade UI can render every plan)
--   - INSERT/UPDATE/DELETE: platform admins only (helper added in 00033)
-- For now, lock writes to no one — 00033 introduces is_platform_admin() and
-- replaces these policies with admin-aware versions.

ALTER TABLE public.capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capability_enum_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_capabilities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS capabilities_read ON public.capabilities;
CREATE POLICY capabilities_read ON public.capabilities
  FOR SELECT TO authenticated USING (is_active = true);

DROP POLICY IF EXISTS capability_enum_values_read ON public.capability_enum_values;
CREATE POLICY capability_enum_values_read ON public.capability_enum_values
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS plans_read ON public.plans;
CREATE POLICY plans_read ON public.plans
  FOR SELECT TO authenticated USING (is_active = true);

DROP POLICY IF EXISTS plan_capabilities_read ON public.plan_capabilities;
CREATE POLICY plan_capabilities_read ON public.plan_capabilities
  FOR SELECT TO authenticated USING (true);

-- Writes intentionally have no policy yet — only service_role bypasses RLS,
-- which is what we want until is_platform_admin() exists.
