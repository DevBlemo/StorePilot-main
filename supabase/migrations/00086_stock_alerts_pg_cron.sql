-- ============================================================================
-- STOREPILOT — Run the stock-alert sweep from Postgres, not Vercel Cron
-- ─────────────────────────────────────────────────────────────────────────────
-- 00083 shipped /api/cron/stock-alerts and scheduled it in vercel.json at
-- */15 * * * *. Vercel's Hobby plan only permits once-daily crons and rejects
-- the DEPLOYMENT outright over it — not the cron, the whole deploy — so every
-- commit after that one silently failed to ship. Nothing was wrong with the
-- code; the platform refused the manifest.
--
-- pg_cron does the same job from a database we already pay for, at the same
-- fifteen-minute cadence, hitting the same endpoint with the same
-- Authorization header. Nothing about the feature changes; only what holds
-- the clock.
--
-- SECRETS ARE NOT IN THIS FILE
-- The URL and CRON_SECRET are read at run time from Supabase Vault, which
-- stores them encrypted. A migration lives in git forever, so a secret pasted
-- into one is a secret published to everyone with repository access. Two
-- values have to exist before the job can do anything — see the block at the
-- bottom of this file for the exact statements, which are run once, by hand,
-- and never committed.
--
-- If either secret is missing the job logs and returns rather than throwing:
-- a cron job that errors every fifteen minutes fills the Postgres log with
-- noise that hides the failure it is trying to report.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

/**
 * Fire one stock-alert sweep.
 *
 * A wrapper rather than inlining net.http_get into the schedule, so the
 * secret lookup, the missing-secret guard and the URL construction are
 * readable and can be tested with a single SELECT.
 *
 * Asynchronous by nature: pg_net queues the request and returns an id
 * immediately. The sweep's own result is therefore never visible here — it
 * lands in net._http_response, and the endpoint's real output is its effect
 * on stock_alert_events. That is the same contract Vercel Cron had.
 */
CREATE OR REPLACE FUNCTION public.run_stock_alerts_sweep()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, vault, pg_temp
AS $$
DECLARE
  v_url    text;
  v_secret text;
  v_id     bigint;
BEGIN
  SELECT decrypted_secret INTO v_url
  FROM vault.decrypted_secrets WHERE name = 'stock_alerts_url';

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets WHERE name = 'stock_alerts_cron_secret';

  IF v_url IS NULL OR v_secret IS NULL THEN
    -- Warning, not exception: this runs every fifteen minutes, and an
    -- exception here would bury the one message worth reading under a flood
    -- of identical stack traces.
    RAISE WARNING
      'run_stock_alerts_sweep: vault secrets stock_alerts_url / stock_alerts_cron_secret are not set; skipping';
    RETURN NULL;
  END IF;

  SELECT net.http_get(
    url     := v_url,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_secret,
      'Content-Type',  'application/json'
    ),
    -- The endpoint claims a batch, emails it and returns. Generous enough for
    -- a slow SMTP round trip, short enough that a wedged request cannot still
    -- be open when the next quarter-hour comes round.
    timeout_milliseconds := 120000
  ) INTO v_id;

  RETURN v_id;
END;
$$;

COMMENT ON FUNCTION public.run_stock_alerts_sweep() IS
  'Calls /api/cron/stock-alerts with the Vault-held CRON_SECRET. Scheduled by pg_cron every 15 minutes; replaces the vercel.json cron the Hobby plan refuses.';

-- Nobody but the scheduler should be able to fire this. It is SECURITY
-- DEFINER and reads a secret, so no tenant role gets EXECUTE.
REVOKE ALL ON FUNCTION public.run_stock_alerts_sweep() FROM PUBLIC;

-- Re-running the migration must not stack duplicate schedules on top of each
-- other; unschedule first, ignoring the error when there is nothing to remove.
DO $$
BEGIN
  PERFORM cron.unschedule('stock-alerts-sweep');
EXCEPTION WHEN OTHERS THEN
  NULL;
END
$$;

SELECT cron.schedule(
  'stock-alerts-sweep',
  '*/15 * * * *',
  $$SELECT public.run_stock_alerts_sweep()$$
);

-- ─── ONE-TIME SETUP, RUN BY HAND ────────────────────────────────────────────
-- Not executed by this migration, and deliberately not committed with real
-- values. Run once in the SQL editor, substituting the CRON_SECRET already
-- set in the Vercel project:
--
--   SELECT vault.create_secret(
--     'https://store-pilot.site/api/cron/stock-alerts',
--     'stock_alerts_url',
--     'Endpoint the pg_cron stock-alert sweep calls'
--   );
--
--   SELECT vault.create_secret(
--     '<the CRON_SECRET from Vercel>',
--     'stock_alerts_cron_secret',
--     'Bearer token for the stock-alert cron endpoint'
--   );
--
-- To rotate later, use vault.update_secret(<id>, <new value>).
--
-- To check it is working:
--   SELECT * FROM cron.job WHERE jobname = 'stock-alerts-sweep';
--   SELECT status, return_message, start_time
--     FROM cron.job_run_details
--    WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname='stock-alerts-sweep')
--    ORDER BY start_time DESC LIMIT 5;
--   SELECT status_code, created FROM net._http_response ORDER BY created DESC LIMIT 5;
-- ============================================================================
