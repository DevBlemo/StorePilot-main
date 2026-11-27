-- 00095: Remove the AI platform (Business Copilot) entirely.
--
-- The AI features were taken out of the app: the copilot chat, product
-- suggestions, pricing advice, inventory insights and the reports summary.
-- This removes what they left in the database:
--
--   * The capabilities 'ai.assistant', 'ai.requests.monthly' and the never-
--     built 'forecasting.ai', so no plan, pricing page or billing screen
--     lists an AI feature. plan_capabilities, overrides and quota_usage rows
--     go with them (ON DELETE CASCADE).
--   * The AI tables (conversations, messages, usage log, response cache,
--     rate limits) and the AI-only RPCs.
--
-- admin_wipe_org_data (00093) still names the AI tables under its 'history'
-- group. That branch only runs when 'history' is requested, which the app no
-- longer offers or accepts, so the function is left as it is.

BEGIN;

DELETE FROM public.capabilities
WHERE key IN ('ai.assistant', 'ai.requests.monthly', 'forecasting.ai');

DROP FUNCTION IF EXISTS public.ai_sales_summary(uuid, timestamptz, timestamptz);
DROP FUNCTION IF EXISTS public.ai_top_products(uuid, timestamptz, timestamptz, integer);
DROP FUNCTION IF EXISTS public.ai_inventory_health(uuid);
DROP FUNCTION IF EXISTS public.ai_slow_movers(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.ai_category_stats(uuid);
DROP FUNCTION IF EXISTS public.check_ai_rate_limit(text, integer);

DROP TABLE IF EXISTS public.ai_messages CASCADE;
DROP TABLE IF EXISTS public.ai_conversations CASCADE;
DROP TABLE IF EXISTS public.ai_usage_log CASCADE;
DROP TABLE IF EXISTS public.ai_response_cache CASCADE;
DROP TABLE IF EXISTS public.ai_rate_limits CASCADE;

COMMIT;
