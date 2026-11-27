-- ============================================================================
-- STOREPILOT — Stock alerts (reorder point / low stock + out of stock)
-- ─────────────────────────────────────────────────────────────────────────────
-- WHY THIS LIVES IN THE DATABASE
-- ──────────────────────────────
-- `inventory.quantity` is written from roughly fifteen places, and they are
-- not all the same *kind* of place:
--
--   TypeScript server actions   checkout, refunds, goods receipt, sales import
--   TypeScript client hooks     stock adjustment dialog, product create/edit
--   SQL RPCs                    submit_stock_take, produce_batch,
--                               ship_transfer, receive_transfer,
--                               admin_void_order, admin_refund_order
--   Offline replay              the sync engine replaying queued sales
--
-- Hooking each of those call sites would mean touching every stock path in
-- the app — the exact change most likely to break selling — and would still
-- miss whichever one gets added next. The one chokepoint they all pass
-- through is the table itself, so detection is a row trigger on
-- public.inventory. Nothing in the sale path changes, and a stock movement
-- that reaches the table can never fail to be considered for an alert.
--
-- WHAT THE TRIGGER DOES *NOT* DO
-- ──────────────────────────────
-- It does not send email. Postgres can't, and reaching out over the network
-- from inside a checkout transaction would tie a customer's sale to Resend
-- being up. The trigger only records state and enqueues an event; a cron
-- drains the queue out-of-band. Classic transactional outbox: the sale
-- commits or rolls back with its own alert record, and delivery is a
-- separate, retryable concern.
--
-- The trigger body is wrapped in an exception handler that swallows
-- everything. Alerting is bookkeeping layered on top of the real work; if it
-- ever throws, the stock write must still commit.
--
-- WHAT GETS ADDED
-- ───────────────
--   stock_notification_recipients — who hears about it. Many per org, each
--                                   optionally scoped to one branch and to
--                                   one or both alert levels.
--   stock_alert_states            — one row per inventory row: the current
--                                   status and the highest level we have
--                                   already emailed. This is the whole
--                                   duplicate-suppression mechanism.
--   stock_alert_events            — the outbox. One row per genuine
--                                   transition, drained by the cron.
--   stock_notifications           — delivery log: one row per email actually
--                                   attempted, with recipients and outcome.
--
-- THE DUPLICATE-SUPPRESSION RULES, IN FULL
-- ────────────────────────────────────────
-- `stock_alert_states.notified_level` holds the highest severity already
-- emailed for that inventory row, or NULL when the row is healthy.
--
--   in_stock    → low_stock       enqueue low          (notified_level := low)
--   in_stock    → out_of_stock    enqueue out          (notified_level := out)
--   low_stock   → out_of_stock    enqueue out          (escalation)
--   low_stock   → low_stock       nothing              (already told them)
--   out_of_stock→ out_of_stock    nothing
--   out_of_stock→ low_stock       nothing, but arm     (notified_level := low)
--                                 — a partial restock is good news; emailing
--                                   "low stock" the moment someone puts
--                                   goods back on the shelf is noise. Setting
--                                   notified_level to low means a later drop
--                                   back to zero DOES re-alert.
--   any         → in_stock        clear, but only past the reset buffer
--                                 (see below)
--
-- FLAP DAMPING. A product sitting exactly on its reorder point would
-- otherwise alert on every sale-then-receipt cycle: 10 → 9 (low) → 10 (in
-- stock, cleared) → 9 (low again). So recovery only clears notified_level
-- once quantity reaches reorder_point * 1.1 — a real restock, not a
-- one-unit wobble. Below that the row stays armed and silent.
--
-- A second, independent guard: a partial unique index allows at most one
-- un-processed event per (inventory row, level), so even a burst of writes
-- inside one transaction can only produce one queued alert.
--
-- SEEDING. Existing inventory is backfilled into stock_alert_states with
-- notified_level = NULL and its *current* status, so installing this
-- migration emails nobody. Alerts begin at the next real stock movement.
-- Product creation (INSERT on inventory) records state but never enqueues:
-- adding a product with an opening count of zero is not a stock event, and a
-- catalogue import must not trigger a mailshot.
-- ============================================================================

-- ─── ENUMS ──────────────────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE public.stock_alert_level AS ENUM ('low_stock', 'out_of_stock');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.stock_alert_event_status AS ENUM (
    'pending',     -- queued, waiting for the drain
    'processing',  -- claimed by a drain run
    'sent',        -- an email carrying this event was accepted by Resend
    'failed',      -- retries exhausted
    'skipped',     -- org disabled this level, or has no reachable recipient
    'stale'        -- sat in the queue past the freshness window
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── STATUS RULE ────────────────────────────────────────────────────────────
-- The DB-side mirror of stockStatusOf() in src/lib/inventory/stock-status.ts.
-- Both must agree, or a badge and an email would disagree about the same row.

CREATE OR REPLACE FUNCTION public.stock_status_of(
  p_quantity numeric,
  p_reorder_point numeric
) RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN COALESCE(p_quantity, 0) <= 0 THEN 'out_of_stock'
    WHEN COALESCE(p_quantity, 0) <= COALESCE(p_reorder_point, 0) THEN 'low_stock'
    ELSE 'in_stock'
  END;
$$;

COMMENT ON FUNCTION public.stock_status_of(numeric, numeric) IS
  'Mirror of stockStatusOf() in src/lib/inventory/stock-status.ts. At or below zero is out; at or below the row''s reorder point is low.';

-- ─── RECIPIENTS ─────────────────────────────────────────────────────────────
-- branch_id NULL means "every branch", which is what an owner or a
-- procurement officer wants. A store manager gets their own branch only.

CREATE TABLE IF NOT EXISTS public.stock_notification_recipients (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id           uuid REFERENCES public.branches(id) ON DELETE CASCADE,
  email               text NOT NULL,
  name                text,
  -- Free text: "Stock Manager", "Procurement", "Supplier — Kofi Ltd". Purely
  -- descriptive, so an org can tell two addresses apart in the list.
  role_label          text,
  notify_low_stock    boolean NOT NULL DEFAULT true,
  notify_out_of_stock boolean NOT NULL DEFAULT true,
  is_active           boolean NOT NULL DEFAULT true,
  created_by          uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT stock_recipients_email_format
    CHECK (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
);

COMMENT ON TABLE public.stock_notification_recipients IS
  'Email addresses that receive low-stock / out-of-stock alerts. branch_id NULL = all branches.';

-- Two partial indexes rather than one with NULLS NOT DISTINCT, which needs
-- PG15. Same effect on any supported version: one row per address per scope.
CREATE UNIQUE INDEX IF NOT EXISTS stock_recipients_org_email_all_branches
  ON public.stock_notification_recipients (org_id, lower(email))
  WHERE branch_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS stock_recipients_org_email_branch
  ON public.stock_notification_recipients (org_id, branch_id, lower(email))
  WHERE branch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS stock_recipients_org_active
  ON public.stock_notification_recipients (org_id)
  WHERE is_active;

DROP TRIGGER IF EXISTS set_updated_at ON public.stock_notification_recipients;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.stock_notification_recipients
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.stock_notification_recipients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_recipients_select ON public.stock_notification_recipients;
CREATE POLICY stock_recipients_select ON public.stock_notification_recipients
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id());

-- Gated by is_org_admin() — the same audience that can already edit
-- organisations.settings, i.e. whoever can change notification preferences
-- today. Adding recipients is not a new privilege, it is the same one.
DROP POLICY IF EXISTS stock_recipients_insert ON public.stock_notification_recipients;
CREATE POLICY stock_recipients_insert ON public.stock_notification_recipients
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_tenant_id() AND public.is_org_admin());

DROP POLICY IF EXISTS stock_recipients_update ON public.stock_notification_recipients;
CREATE POLICY stock_recipients_update ON public.stock_notification_recipients
  FOR UPDATE TO authenticated
  USING (org_id = public.get_tenant_id() AND public.is_org_admin())
  WITH CHECK (org_id = public.get_tenant_id());

DROP POLICY IF EXISTS stock_recipients_delete ON public.stock_notification_recipients;
CREATE POLICY stock_recipients_delete ON public.stock_notification_recipients
  FOR DELETE TO authenticated
  USING (org_id = public.get_tenant_id() AND public.is_org_admin());

DROP POLICY IF EXISTS stock_recipients_platform_admin_read ON public.stock_notification_recipients;
CREATE POLICY stock_recipients_platform_admin_read ON public.stock_notification_recipients
  FOR SELECT TO authenticated USING (public.is_platform_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_notification_recipients TO authenticated;

-- ─── DELIVERY LOG ───────────────────────────────────────────────────────────
-- One row per email attempted. Declared before stock_alert_events because
-- events carry an FK back to the notification that finally carried them.

CREATE TABLE IF NOT EXISTS public.stock_notifications (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id           uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  level               public.stock_alert_level NOT NULL,
  -- Snapshot, not a join: an audit trail has to survive a recipient being
  -- deleted, and has to record where the mail actually went that day.
  recipients          text[] NOT NULL DEFAULT '{}',
  product_count       integer NOT NULL DEFAULT 0,
  subject             text NOT NULL,
  status              text NOT NULL CHECK (status IN ('sent', 'failed')),
  provider_message_id text,
  error               text,
  created_at          timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.stock_notifications IS
  'History of stock alert emails: who they went to, how many products, and whether Resend accepted them.';

CREATE INDEX IF NOT EXISTS stock_notifications_org_recent
  ON public.stock_notifications (org_id, created_at DESC);

ALTER TABLE public.stock_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_notifications_select ON public.stock_notifications;
CREATE POLICY stock_notifications_select ON public.stock_notifications
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id());

DROP POLICY IF EXISTS stock_notifications_platform_admin_read ON public.stock_notifications;
CREATE POLICY stock_notifications_platform_admin_read ON public.stock_notifications
  FOR SELECT TO authenticated USING (public.is_platform_admin());

-- Read-only to tenants. Rows are written by the drain under the service role.
GRANT SELECT ON public.stock_notifications TO authenticated;

-- ─── ALERT STATE (the duplicate-suppression brain) ──────────────────────────

CREATE TABLE IF NOT EXISTS public.stock_alert_states (
  inventory_id       uuid PRIMARY KEY REFERENCES public.inventory(id) ON DELETE CASCADE,
  org_id             uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id          uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  product_id         uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id         uuid,
  -- Current status as of the last stock write: in_stock | low_stock | out_of_stock
  status             text NOT NULL,
  -- Highest severity already EMAILED. NULL = healthy / nothing outstanding.
  notified_level     public.stock_alert_level,
  notified_at        timestamptz,
  recovered_at       timestamptz,
  last_quantity      numeric(12, 4) NOT NULL DEFAULT 0,
  last_reorder_point numeric(12, 4) NOT NULL DEFAULT 0,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.stock_alert_states IS
  'Per-inventory-row alert state. notified_level is what stops the same product emailing twice for one episode.';
COMMENT ON COLUMN public.stock_alert_states.notified_level IS
  'Set when an event is ENQUEUED, not when the email lands — otherwise a burst of stock writes would queue one alert each while delivery was still in flight.';

CREATE INDEX IF NOT EXISTS stock_alert_states_org_outstanding
  ON public.stock_alert_states (org_id, notified_at)
  WHERE notified_level IS NOT NULL;

ALTER TABLE public.stock_alert_states ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_alert_states_select ON public.stock_alert_states;
CREATE POLICY stock_alert_states_select ON public.stock_alert_states
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id());

DROP POLICY IF EXISTS stock_alert_states_platform_admin_read ON public.stock_alert_states;
CREATE POLICY stock_alert_states_platform_admin_read ON public.stock_alert_states
  FOR SELECT TO authenticated USING (public.is_platform_admin());

GRANT SELECT ON public.stock_alert_states TO authenticated;

-- ─── EVENT OUTBOX ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.stock_alert_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  inventory_id    uuid NOT NULL REFERENCES public.inventory(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id      uuid,
  level           public.stock_alert_level NOT NULL,
  -- Snapshot at trigger time. The email quotes these, not a later re-read, so
  -- the figures in the mail match the moment that actually crossed the line.
  quantity        numeric(12, 4) NOT NULL,
  reorder_point   numeric(12, 4) NOT NULL,
  previous_status text,
  -- 'stock_change' = a real transition. 'reminder' = still outstanding after
  -- the org's configured repeat window.
  trigger_source  text NOT NULL DEFAULT 'stock_change',
  status          public.stock_alert_event_status NOT NULL DEFAULT 'pending',
  attempts        integer NOT NULL DEFAULT 0,
  last_error      text,
  notification_id uuid REFERENCES public.stock_notifications(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- When a drain run took ownership. Distinct from created_at because the
  -- stuck-run reclaim keys on it: a backlogged event can be hours old and
  -- still have been claimed one second ago, and reclaiming on age would let
  -- an overlapping run re-send what the first run is still working through.
  claimed_at      timestamptz,
  processed_at    timestamptz
);

COMMENT ON TABLE public.stock_alert_events IS
  'Transactional outbox for stock alerts. Written by the inventory trigger, drained by /api/cron/stock-alerts.';

-- At most one un-processed event per inventory row per level. The second
-- guard against duplicates, independent of notified_level: even a burst of
-- writes in one transaction can only leave one queued alert behind.
CREATE UNIQUE INDEX IF NOT EXISTS stock_alert_events_one_open_per_row
  ON public.stock_alert_events (inventory_id, level)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS stock_alert_events_drain
  ON public.stock_alert_events (status, created_at)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS stock_alert_events_org_recent
  ON public.stock_alert_events (org_id, created_at DESC);

ALTER TABLE public.stock_alert_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_alert_events_select ON public.stock_alert_events;
CREATE POLICY stock_alert_events_select ON public.stock_alert_events
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id());

DROP POLICY IF EXISTS stock_alert_events_platform_admin_read ON public.stock_alert_events;
CREATE POLICY stock_alert_events_platform_admin_read ON public.stock_alert_events
  FOR SELECT TO authenticated USING (public.is_platform_admin());

GRANT SELECT ON public.stock_alert_events TO authenticated;

-- ─── DETECTION TRIGGER ──────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.handle_inventory_stock_alert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_tracked       boolean;
  v_new_status    text;
  v_old_status    text;
  v_level         public.stock_alert_level;
  v_notified      public.stock_alert_level;
  v_state_found   boolean := false;
  v_reset_at      numeric;
  v_should_notify boolean := false;
BEGIN
  -- Everything here is best-effort bookkeeping riding along with somebody
  -- else's transaction — a sale, a stock take, a transfer, a goods receipt.
  -- If any of it fails, the stock write must still commit. Hence the blanket
  -- handler: a warning in the Postgres log, never a rolled-back sale.
  BEGIN
    SELECT (p.track_inventory AND p.is_active) INTO v_tracked
    FROM public.products p
    WHERE p.id = NEW.product_id;

    -- Services, and anything else deliberately not stocked, have no reorder
    -- point worth honouring. A discontinued product is skipped for the same
    -- reason: "reorder this" is the wrong advice about something the shop has
    -- taken off the catalogue.
    IF COALESCE(v_tracked, false) = false THEN
      RETURN NULL;
    END IF;

    v_new_status := public.stock_status_of(NEW.quantity, NEW.reorder_point);

    -- A brand-new inventory row is a catalogue entry, not a stock movement.
    -- Record where it starts; say nothing.
    IF TG_OP = 'INSERT' THEN
      INSERT INTO public.stock_alert_states (
        inventory_id, org_id, branch_id, product_id, variant_id,
        status, notified_level, last_quantity, last_reorder_point, updated_at
      ) VALUES (
        NEW.id, NEW.org_id, NEW.branch_id, NEW.product_id, NEW.variant_id,
        v_new_status, NULL, NEW.quantity, NEW.reorder_point, now()
      )
      ON CONFLICT (inventory_id) DO NOTHING;
      RETURN NULL;
    END IF;

    v_old_status := public.stock_status_of(OLD.quantity, OLD.reorder_point);

    -- Nothing moved and no threshold was retouched: cheapest possible exit,
    -- which matters because this runs on every line of every sale.
    IF v_new_status = v_old_status
       AND NEW.quantity = OLD.quantity
       AND NEW.reorder_point = OLD.reorder_point THEN
      RETURN NULL;
    END IF;

    SELECT s.notified_level INTO v_notified
    FROM public.stock_alert_states s
    WHERE s.inventory_id = NEW.id;
    v_state_found := FOUND;

    v_level := CASE v_new_status
      WHEN 'out_of_stock' THEN 'out_of_stock'::public.stock_alert_level
      WHEN 'low_stock'    THEN 'low_stock'::public.stock_alert_level
      ELSE NULL
    END;

    IF v_level IS NULL THEN
      -- Recovered. Only disarm once stock has cleared the reorder point by a
      -- margin: a product oscillating across its threshold on consecutive
      -- sales would otherwise re-alert every time it dipped.
      v_reset_at := CASE
        WHEN COALESCE(NEW.reorder_point, 0) > 0 THEN NEW.reorder_point * 1.1
        ELSE 0
      END;

      IF NEW.quantity > v_reset_at THEN
        v_notified := NULL;

        -- Restocked before the queue was drained. An email saying "you have
        -- run out" that arrives after somebody already filled the shelf is
        -- worse than no email: it sends a manager to check a healthy product.
        UPDATE public.stock_alert_events
        SET status = 'skipped',
            last_error = 'Superseded — stock recovered before delivery',
            processed_at = now()
        WHERE inventory_id = NEW.id
          AND status = 'pending';
      END IF;
    ELSIF v_notified IS NULL THEN
      -- First alert of this episode.
      v_should_notify := true;
      v_notified := v_level;
    ELSIF v_notified = 'low_stock' AND v_level = 'out_of_stock' THEN
      -- Escalation. Running out is materially worse news than running low,
      -- so it earns its own email even though we already wrote once.
      v_should_notify := true;
      v_notified := v_level;

      -- If the low-stock alert is still sitting in the queue, it is now
      -- obsolete — the out-of-stock mail about to be queued carries strictly
      -- more urgent information about the same product. Send one, not two.
      UPDATE public.stock_alert_events
      SET status = 'skipped',
          last_error = 'Superseded by out-of-stock alert',
          processed_at = now()
      WHERE inventory_id = NEW.id
        AND level = 'low_stock'
        AND status = 'pending';
    ELSE
      -- Same level again, or a de-escalation from out to low after a partial
      -- restock. Stay quiet, but record the level so a later slide back down
      -- is heard.
      v_notified := v_level;
    END IF;

    IF v_state_found THEN
      UPDATE public.stock_alert_states s
      SET status             = v_new_status,
          notified_level     = v_notified,
          notified_at        = CASE WHEN v_should_notify THEN now() ELSE s.notified_at END,
          recovered_at       = CASE WHEN v_level IS NULL AND v_notified IS NULL
                                    THEN now() ELSE s.recovered_at END,
          last_quantity      = NEW.quantity,
          last_reorder_point = NEW.reorder_point,
          updated_at         = now()
      WHERE s.inventory_id = NEW.id;
    ELSE
      -- Pre-existing inventory row that predates the backfill, or one whose
      -- state row was pruned. Adopt it now.
      INSERT INTO public.stock_alert_states (
        inventory_id, org_id, branch_id, product_id, variant_id,
        status, notified_level, notified_at, last_quantity, last_reorder_point, updated_at
      ) VALUES (
        NEW.id, NEW.org_id, NEW.branch_id, NEW.product_id, NEW.variant_id,
        v_new_status, v_notified,
        CASE WHEN v_should_notify THEN now() ELSE NULL END,
        NEW.quantity, NEW.reorder_point, now()
      )
      ON CONFLICT (inventory_id) DO UPDATE
      SET status             = EXCLUDED.status,
          notified_level     = EXCLUDED.notified_level,
          -- Carried through on the conflict path too: a state row that says
          -- "notified at level X" but has no notified_at can never be picked
          -- up by the repeat sweep, which requires both.
          notified_at        = COALESCE(EXCLUDED.notified_at,
                                        stock_alert_states.notified_at),
          last_quantity      = EXCLUDED.last_quantity,
          last_reorder_point = EXCLUDED.last_reorder_point,
          updated_at         = now();
    END IF;

    IF v_should_notify THEN
      INSERT INTO public.stock_alert_events (
        org_id, branch_id, inventory_id, product_id, variant_id,
        level, quantity, reorder_point, previous_status, trigger_source
      ) VALUES (
        NEW.org_id, NEW.branch_id, NEW.id, NEW.product_id, NEW.variant_id,
        v_level, NEW.quantity, NEW.reorder_point, v_old_status, 'stock_change'
      )
      ON CONFLICT DO NOTHING;
    END IF;

  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'stock alert trigger skipped for inventory % : %', NEW.id, SQLERRM;
  END;

  RETURN NULL;
END;
$$;

COMMENT ON FUNCTION public.handle_inventory_stock_alert() IS
  'AFTER trigger on inventory. Records alert state and enqueues outbox events. Never raises — a failure here must not roll back the stock write that carried it.';

DROP TRIGGER IF EXISTS stock_alert_trigger ON public.inventory;
CREATE TRIGGER stock_alert_trigger
  AFTER INSERT OR UPDATE OF quantity, reorder_point ON public.inventory
  FOR EACH ROW EXECUTE FUNCTION public.handle_inventory_stock_alert();

-- ─── DRAIN: CLAIM ───────────────────────────────────────────────────────────
-- Service-role only. FOR UPDATE SKIP LOCKED so two overlapping cron runs (or
-- a manual run alongside the schedule) can never claim the same event twice.

CREATE OR REPLACE FUNCTION public.claim_stock_alert_events(
  p_limit         integer  DEFAULT 500,
  p_max_attempts  integer  DEFAULT 5,
  p_stale_after   interval DEFAULT '3 days'::interval,
  p_reclaim_after interval DEFAULT '15 minutes'::interval
) RETURNS SETOF public.stock_alert_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  -- An alert nobody drained for three days is no longer news. Retire it so it
  -- can't surprise someone with a stale figure, and so the partial unique
  -- index stops blocking fresh events for that row.
  UPDATE public.stock_alert_events
  SET status = 'stale', processed_at = now()
  WHERE status = 'pending'
    AND created_at < now() - p_stale_after;

  -- A run that died mid-flight leaves rows stuck in 'processing'. Return them
  -- to the queue; attempts still bounds how often that can repeat. Keyed on
  -- claimed_at, NOT created_at — an event queued hours ago and claimed
  -- seconds ago is being worked on right now, and stealing it back would
  -- double-send it.
  UPDATE public.stock_alert_events
  SET status = 'pending'
  WHERE status = 'processing'
    AND COALESCE(claimed_at, created_at) < now() - p_reclaim_after;

  RETURN QUERY
  UPDATE public.stock_alert_events e
  SET status = 'processing', attempts = e.attempts + 1, claimed_at = now()
  WHERE e.id IN (
    SELECT c.id
    FROM public.stock_alert_events c
    WHERE c.status = 'pending'
      AND c.attempts < p_max_attempts
    ORDER BY c.created_at
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  RETURNING e.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_stock_alert_events(integer, integer, interval, interval) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_stock_alert_events(integer, integer, interval, interval) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stock_alert_events(integer, integer, interval, interval) TO service_role;

-- ─── DRAIN: COMPLETE ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.complete_stock_alert_events(
  p_ids             uuid[],
  p_status          text,
  p_notification_id uuid DEFAULT NULL,
  p_error           text DEFAULT NULL,
  p_max_attempts    integer DEFAULT 5
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_count integer;
BEGIN
  IF p_ids IS NULL OR array_length(p_ids, 1) IS NULL THEN
    RETURN 0;
  END IF;

  IF p_status = 'retry' THEN
    -- Back to pending unless the budget is spent, in which case it becomes a
    -- terminal failure that stays visible in the history rather than looping.
    UPDATE public.stock_alert_events
    SET status       = CASE WHEN attempts >= p_max_attempts THEN 'failed'::public.stock_alert_event_status
                            ELSE 'pending'::public.stock_alert_event_status END,
        last_error   = p_error,
        processed_at = CASE WHEN attempts >= p_max_attempts THEN now() ELSE NULL END
    WHERE id = ANY (p_ids);
  ELSE
    UPDATE public.stock_alert_events
    SET status          = p_status::public.stock_alert_event_status,
        last_error      = p_error,
        notification_id = COALESCE(p_notification_id, notification_id),
        processed_at    = now()
    WHERE id = ANY (p_ids);
  END IF;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_stock_alert_events(uuid[], text, uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_stock_alert_events(uuid[], text, uuid, text, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.complete_stock_alert_events(uuid[], text, uuid, text, integer) TO service_role;

-- ─── DRAIN: REPEAT REMINDERS ────────────────────────────────────────────────
-- Opt-in per org via settings.notifications.stock_alert_repeat_days. Zero or
-- absent (the default) means an episode is announced exactly once. A shop
-- that wants chasing sets 1, 3 or 7.
--
-- Only re-enqueues rows whose LIVE quantity still matches the level already
-- notified, so a product quietly restocked between runs is never chased.

CREATE OR REPLACE FUNCTION public.enqueue_stock_alert_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_count integer;
BEGIN
  WITH org_cfg AS (
    SELECT o.id AS org_id,
           (o.settings -> 'notifications' ->> 'stock_alert_repeat_days')::integer AS days
    FROM public.organisations o
    WHERE o.deleted_at IS NULL
      AND o.is_active
      -- Regex guard: settings is free-form jsonb, and a bad cast here would
      -- take out the whole sweep for every tenant.
      AND o.settings -> 'notifications' ->> 'stock_alert_repeat_days' ~ '^[0-9]{1,3}$'
  ),
  due AS (
    SELECT s.inventory_id, s.org_id, s.branch_id, s.product_id, s.variant_id,
           s.notified_level, i.quantity, i.reorder_point, s.status
    FROM public.stock_alert_states s
    JOIN org_cfg c   ON c.org_id = s.org_id AND c.days > 0
    JOIN public.inventory i ON i.id = s.inventory_id
    JOIN public.products p  ON p.id = s.product_id
    WHERE s.notified_level IS NOT NULL
      AND s.notified_at IS NOT NULL
      AND s.notified_at < now() - make_interval(days => c.days)
      AND p.track_inventory
      AND p.is_active
      AND public.stock_status_of(i.quantity, i.reorder_point) = s.notified_level::text
  ),
  queued AS (
    INSERT INTO public.stock_alert_events (
      org_id, branch_id, inventory_id, product_id, variant_id,
      level, quantity, reorder_point, previous_status, trigger_source
    )
    SELECT org_id, branch_id, inventory_id, product_id, variant_id,
           notified_level, quantity, reorder_point, status, 'reminder'
    FROM due
    ON CONFLICT DO NOTHING
    RETURNING inventory_id
  ),
  touched AS (
    UPDATE public.stock_alert_states s
    SET notified_at = now(), updated_at = now()
    WHERE s.inventory_id IN (SELECT inventory_id FROM queued)
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM touched;

  RETURN COALESCE(v_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_stock_alert_reminders() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enqueue_stock_alert_reminders() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_stock_alert_reminders() TO service_role;

-- ─── PRIVILEGE HARDENING ────────────────────────────────────────────────────
-- Supabase ships ALTER DEFAULT PRIVILEGES granting ALL on every new table in
-- `public` to anon, authenticated AND service_role. RLS already stops anon
-- dead — every policy above is TO authenticated, so anon matches none — but a
-- table anon cannot read has no business also being one it holds INSERT on.
-- Take the privilege away rather than leaning on RLS alone.
--
-- Same reasoning for the three tables documented above as read-only to
-- tenants: RLS denies the writes (no INSERT/UPDATE/DELETE policy exists), and
-- now the grant does too. Two independent mechanisms, so neither one being
-- edited later silently opens the other.

REVOKE ALL ON public.stock_notification_recipients FROM anon, PUBLIC;
REVOKE ALL ON public.stock_alert_states            FROM anon, PUBLIC;
REVOKE ALL ON public.stock_alert_events            FROM anon, PUBLIC;
REVOKE ALL ON public.stock_notifications           FROM anon, PUBLIC;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.stock_alert_states  FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.stock_alert_events  FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.stock_notifications FROM authenticated;
REVOKE TRUNCATE ON public.stock_notification_recipients FROM authenticated;

-- The drain runs as service_role and writes all four. Explicit rather than
-- inherited, so the grant survives anyone tightening default privileges.
GRANT ALL ON public.stock_notification_recipients TO service_role;
GRANT ALL ON public.stock_alert_states            TO service_role;
GRANT ALL ON public.stock_alert_events            TO service_role;
GRANT ALL ON public.stock_notifications           TO service_role;

-- ─── BACKFILL ───────────────────────────────────────────────────────────────
-- Seed every existing inventory row at its CURRENT status with
-- notified_level = NULL. Installing this migration therefore emails nobody:
-- a product that has been low for months stays silent until its stock next
-- moves, at which point it is a genuine, current event worth hearing about.

INSERT INTO public.stock_alert_states (
  inventory_id, org_id, branch_id, product_id, variant_id,
  status, notified_level, last_quantity, last_reorder_point, updated_at
)
SELECT i.id, i.org_id, i.branch_id, i.product_id, i.variant_id,
       public.stock_status_of(i.quantity, i.reorder_point),
       NULL, i.quantity, i.reorder_point, now()
FROM public.inventory i
ON CONFLICT (inventory_id) DO NOTHING;
