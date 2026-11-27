-- ============================================================================
-- STOREPILOT — AI Platform Foundation
-- ─────────────────────────────────────────────────────────────────────────────
-- Tables, RLS, rate limiting, and capability seeding for the AI Business
-- Copilot layer:
--
--   ai_conversations / ai_messages — copilot chat history (personal to the
--     user who had the conversation, scoped inside their org).
--   ai_usage_log     — append-only telemetry for every AI invocation
--     (tokens, cost, latency, status). Powers per-org spend visibility.
--   ai_response_cache — short-TTL cache of deterministic AI responses
--     (e.g. product suggestions for the same normalized name).
--   ai_rate_limits   — fixed-window per-user burst limiter, mutated only
--     through check_ai_rate_limit() (SECURITY DEFINER).
--
-- Capabilities: `ai.assistant` (boolean gate) and `ai.requests.monthly`
-- (monthly quota, metered through the existing consume_quota() machinery).
-- AI ships on ALL plans with tiered quotas — values are launch defaults,
-- tunable from the admin UI like every other capability.
--
-- Idempotent: CREATE IF NOT EXISTS + ON CONFLICT DO UPDATE.
-- ============================================================================

-- ─── AI CONVERSATIONS ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id   uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title       text,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_user
  ON public.ai_conversations (user_id, updated_at DESC)
  WHERE status = 'active';

DROP TRIGGER IF EXISTS set_updated_at ON public.ai_conversations;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.ai_conversations
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ─── AI MESSAGES ────────────────────────────────────────────────────────────
-- content holds the AI SDK UIMessage `parts` array (text, tool calls, tool
-- results) so conversations rehydrate exactly as they streamed.

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  -- Denormalized so RLS stays a flat predicate (invoice_items pattern).
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'tool')),
  content         jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation
  ON public.ai_messages (conversation_id, created_at);

-- ─── AI USAGE LOG (append-only) ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.ai_usage_log (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id         uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  user_id           uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  conversation_id   uuid REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
  feature           text NOT NULL,
  model             text NOT NULL,
  prompt_version    text,
  prompt_tokens     integer NOT NULL DEFAULT 0,
  completion_tokens integer NOT NULL DEFAULT 0,
  total_tokens      integer GENERATED ALWAYS AS (prompt_tokens + completion_tokens) STORED,
  cost_usd          numeric(10, 6),
  latency_ms        integer,
  cached            boolean NOT NULL DEFAULT false,
  status            text NOT NULL CHECK (status IN ('ok', 'error', 'rate_limited', 'invalid_output')),
  error_code        text,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_org_time
  ON public.ai_usage_log (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_feature
  ON public.ai_usage_log (feature, created_at DESC);

-- ─── AI RESPONSE CACHE ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.ai_response_cache (
  org_id     uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  -- sha256 of (task input + prompt version + model id) — computed in app code.
  cache_key  text NOT NULL,
  feature    text NOT NULL,
  response   jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (org_id, cache_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_cache_expiry
  ON public.ai_response_cache (expires_at);

-- ─── AI RATE LIMITS (fixed 60s window) ──────────────────────────────────────
-- Mutated exclusively via check_ai_rate_limit(). State lives in Postgres so
-- the limiter works across serverless instances. Stale windows are cleaned
-- opportunistically on each call — no cron required.

CREATE TABLE IF NOT EXISTS public.ai_rate_limits (
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bucket        text NOT NULL,
  window_start  timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0,

  PRIMARY KEY (user_id, bucket, window_start)
);

CREATE OR REPLACE FUNCTION public.check_ai_rate_limit(p_bucket text, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_window timestamptz := date_trunc('minute', now());
  v_count  integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Opportunistic cleanup of this user's stale windows.
  DELETE FROM public.ai_rate_limits
  WHERE user_id = v_uid AND window_start < now() - interval '5 minutes';

  INSERT INTO public.ai_rate_limits (user_id, bucket, window_start, request_count)
  VALUES (v_uid, p_bucket, v_window, 1)
  ON CONFLICT (user_id, bucket, window_start)
  DO UPDATE SET request_count = ai_rate_limits.request_count + 1
  RETURNING request_count INTO v_count;

  RETURN jsonb_build_object(
    'allowed', v_count <= p_limit,
    'used', v_count,
    'limit', p_limit,
    'retry_after_seconds',
      GREATEST(0, EXTRACT(EPOCH FROM (v_window + interval '60 seconds' - now())))::integer
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_ai_rate_limit(text, integer) FROM public;
GRANT EXECUTE ON FUNCTION public.check_ai_rate_limit(text, integer) TO authenticated;

-- ─── ROW LEVEL SECURITY ─────────────────────────────────────────────────────

-- Conversations: personal to their owner, inside the tenant.
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_conversations_owner ON public.ai_conversations;
CREATE POLICY ai_conversations_owner ON public.ai_conversations
  FOR ALL TO authenticated
  USING (org_id = public.get_tenant_id() AND user_id = auth.uid())
  WITH CHECK (org_id = public.get_tenant_id() AND user_id = auth.uid());

-- Messages: through the parent conversation's ownership.
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_messages_owner ON public.ai_messages;
CREATE POLICY ai_messages_owner ON public.ai_messages
  FOR ALL TO authenticated
  USING (
    org_id = public.get_tenant_id()
    AND EXISTS (
      SELECT 1 FROM public.ai_conversations c
      WHERE c.id = conversation_id AND c.user_id = auth.uid()
    )
  )
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND EXISTS (
      SELECT 1 FROM public.ai_conversations c
      WHERE c.id = conversation_id AND c.user_id = auth.uid()
    )
  );

-- Usage log: org-wide read (owner dashboards + platform admins), self-insert
-- only, and immutable — no UPDATE/DELETE policies at all.
ALTER TABLE public.ai_usage_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_usage_tenant_read ON public.ai_usage_log;
CREATE POLICY ai_usage_tenant_read ON public.ai_usage_log
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id() OR public.is_platform_admin());
DROP POLICY IF EXISTS ai_usage_self_insert ON public.ai_usage_log;
CREATE POLICY ai_usage_self_insert ON public.ai_usage_log
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_tenant_id() AND user_id = auth.uid());

-- Response cache: shared inside the tenant.
ALTER TABLE public.ai_response_cache ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_cache_tenant ON public.ai_response_cache;
CREATE POLICY ai_cache_tenant ON public.ai_response_cache
  FOR ALL TO authenticated
  USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

-- Rate limits: RLS on, zero policies — rows are reachable only through the
-- SECURITY DEFINER function above.
ALTER TABLE public.ai_rate_limits ENABLE ROW LEVEL SECURITY;

-- ─── CAPABILITY SEED ────────────────────────────────────────────────────────

INSERT INTO public.capabilities (key, label, description, type, category, default_value, quota_period, quota_unit, scope, sort_order) VALUES
  ('ai.assistant',        'AI Business Copilot',   'AI-powered product suggestions, pricing analysis, financial projections, inventory insights, and the copilot chat assistant.', 'boolean', 'ai', 'false'::jsonb, NULL,      NULL,       'org', 400),
  ('ai.requests.monthly', 'AI requests per month', 'Number of AI requests (suggestions, insights, analyses, chat messages) per billing cycle.',                                    'quota',   'ai', '0'::jsonb,     'monthly', 'requests', 'org', 410)
ON CONFLICT (key) DO UPDATE SET
  label = EXCLUDED.label,
  description = EXCLUDED.description,
  type = EXCLUDED.type,
  category = EXCLUDED.category,
  default_value = EXCLUDED.default_value,
  quota_period = EXCLUDED.quota_period,
  quota_unit = EXCLUDED.quota_unit,
  scope = EXCLUDED.scope,
  sort_order = EXCLUDED.sort_order;

-- AI ships on every plan; the quota is the differentiator. -1 = unlimited.
WITH plan_ids AS (
  SELECT
    (SELECT id FROM public.plans WHERE code = 'basic')    AS basic,
    (SELECT id FROM public.plans WHERE code = 'grow')     AS grow,
    (SELECT id FROM public.plans WHERE code = 'advanced') AS advanced,
    (SELECT id FROM public.plans WHERE code = 'plus')     AS plus
)
INSERT INTO public.plan_capabilities (plan_id, capability_key, value)
SELECT plan_id, capability_key, value FROM (
  VALUES
  -- (capability_key, basic, grow, advanced, plus)
  ('ai.assistant',        'true'::jsonb, 'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('ai.requests.monthly', '200'::jsonb,  '1000'::jsonb,  '2500'::jsonb,  '-1'::jsonb)
) AS m(capability_key, basic_v, grow_v, advanced_v, plus_v)
CROSS JOIN plan_ids
CROSS JOIN LATERAL (
  VALUES
    (plan_ids.basic,    m.basic_v),
    (plan_ids.grow,     m.grow_v),
    (plan_ids.advanced, m.advanced_v),
    (plan_ids.plus,     m.plus_v)
) AS p(plan_id, value)
WHERE plan_id IS NOT NULL
ON CONFLICT (plan_id, capability_key) DO UPDATE SET
  value = EXCLUDED.value,
  updated_at = now();
