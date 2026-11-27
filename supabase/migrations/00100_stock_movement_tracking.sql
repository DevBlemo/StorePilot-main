-- ============================================================================
-- 00100 — Stock movement & sales tracking
--
-- WHY
--   Owners need to see how each product's stock went down, day by day, who
--   was behind every change, and which changes need a closer look, without
--   relying on what cashiers tell them. Everything here reads records the
--   app already keeps; nothing new is asked of the till.
--
-- WHERE THE FIGURES COME FROM
--   stock_adjustments  every recorded stock change, with who and why. A sale
--                      writes one ("Sale - Order …"), as do refunds,
--                      cancellations, deliveries, transfers, stock takes,
--                      corrections and losses.
--   audit_logs         every change to inventory.quantity itself, written
--                      by a database trigger whatever made the change
--                      (append-only since 00093).
--
--   Stock that changed with no matching record is the one thing a reason
--   can't explain, so the two are compared: changes to the stock figure and
--   records of changes are grouped per product into bursts (anything within
--   two minutes of each other, since the app writes them as separate
--   requests a moment apart). A burst where the stock moved by a different
--   amount than the records say is reported as "changed without a record",
--   with who changed it and when. It also counts as a movement of its own, so
--   opening + movements = closing always holds.
--
-- OPENING AND CLOSING STOCK
--   Worked back from the stock today: closing = stock now − everything after
--   the period; opening = closing − everything in the period. A change
--   entered late (00099) counts on the day it is dated.
--
-- WHO     Owners, admins and managers (is_org_admin()), the same people who
--         can read the activity trail these reports are built on.
--
-- ALSO    Stock movement records can no longer be deleted or rewritten from
--         the app or the API. An owner or manager can still relabel one
--         (reason and notes only, as "Was an entry mistake" does); the
--         activity trail keeps the before and after.
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_adjustments' AND column_name = 'recorded_at'
  ) THEN
    RAISE EXCEPTION 'Apply migration 00099_stock_adjustment_dates.sql first: this one needs stock_adjustments.recorded_at.';
  END IF;
END
$$;

BEGIN;

-- ─── Indexes ────────────────────────────────────────────────────────────────
-- stock_adjustments had only its primary key; every report here filters it
-- by organisation, product and date.

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_org_created
  ON public.stock_adjustments (org_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_adjustments_org_recorded
  ON public.stock_adjustments (org_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_stock_adjustments_product
  ON public.stock_adjustments (product_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_inventory_time
  ON public.audit_logs (org_id, created_at) WHERE entity_type = 'inventory';

-- ─── What kind of movement a record is ──────────────────────────────────────
-- The reason alone is too coarse ("other" covers sales; "return" covers
-- refunds and cancellations), so the notes every writer stamps decide it.
--
--   sale             sold at the till or entered by hand
--   sale_corrected   an owner corrected a completed sale's quantity (00096)
--   sale_cancelled   a sale was cancelled and its stock put back
--   refund           a customer was refunded and the goods came back
--   customer_return  goods brought back, recorded by hand
--   received         a delivery, purchase order or production
--   opening_stock    stock entered when the product was created or imported
--   damage / theft   recorded losses
--   count_short      a count found less than recorded
--   count_over       a count found more than recorded
--   till_shortfall   the till sold more than the system had, so the
--                    difference was booked in first
--   transfer_in / transfer_out / production_in / production_out
--   entry_mistake    a typing mistake corrected
--   cleared          stock written off when a product stopped being tracked
--   other            anything else

CREATE OR REPLACE FUNCTION public.stock_movement_kind(
  p_reason public.adjustment_reason,
  p_notes text,
  p_qty numeric
)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT CASE
    WHEN p_reason = 'other' AND p_notes LIKE 'Sale - Order %' THEN 'sale'
    WHEN p_notes LIKE 'Sale corrected - sale %' THEN 'sale_corrected'
    WHEN p_reason = 'return' AND p_notes LIKE 'Order cancelled - %' THEN 'sale_cancelled'
    WHEN p_reason = 'return' AND p_notes LIKE 'Refund - Order %' THEN 'refund'
    WHEN p_reason = 'return' THEN 'customer_return'
    WHEN p_reason = 'count_correction'
         AND (p_notes LIKE 'Sold % more than recorded stock at the till%'
              OR p_notes LIKE 'Recorded stock was short by %') THEN 'till_shortfall'
    WHEN p_reason = 'count_correction' AND p_qty < 0 THEN 'count_short'
    WHEN p_reason = 'count_correction' THEN 'count_over'
    WHEN p_reason = 'received'
         AND p_notes IN ('Opening stock from product import', 'Initial stock at product creation') THEN 'opening_stock'
    WHEN p_reason = 'received' THEN 'received'
    WHEN p_reason::text IN ('damage', 'theft', 'transfer_in', 'transfer_out', 'production_in', 'production_out')
      THEN p_reason::text
    WHEN p_notes LIKE 'Entry mistake%' THEN 'entry_mistake'
    WHEN p_notes LIKE 'Stock cleared%' THEN 'cleared'
    ELSE 'other'
  END
$$;

-- The sale a movement belongs to, from the 8-character reference in its notes.
CREATE OR REPLACE FUNCTION public.stock_movement_order_ref(p_notes text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT lower(substring(coalesce(p_notes, '') FROM '(?:Order|sale) ([0-9A-Fa-f]{8})'))
$$;

-- ─── Every stock movement in a window ───────────────────────────────────────
-- Recorded movements dated in [p_from, p_to), plus stock changes that have
-- no record (kind 'unrecorded'). Ordinary products only (no variants), as
-- everywhere else in stock reporting.

CREATE OR REPLACE FUNCTION public.stock_movement_events(
  p_branch_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS TABLE (
  source text,
  ref_id uuid,
  branch_id uuid,
  product_id uuid,
  occurred_at timestamptz,
  recorded_at timestamptz,
  user_id uuid,
  kind text,
  quantity numeric,
  notes text,
  qty_before numeric,
  qty_after numeric
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH inv_ev AS (
    SELECT
      a.created_at AS t,
      a.user_id,
      (coalesce(a.new_values, a.old_values)->>'branch_id')::uuid AS branch_id,
      (coalesce(a.new_values, a.old_values)->>'product_id')::uuid AS product_id,
      CASE WHEN a.action = 'create' THEN 0 ELSE coalesce((a.old_values->>'quantity')::numeric, 0) END AS q_before,
      CASE WHEN a.action = 'delete' THEN 0 ELSE coalesce((a.new_values->>'quantity')::numeric, 0) END AS q_after
    FROM public.audit_logs a
    WHERE a.org_id = public.get_tenant_id()
      AND a.entity_type = 'inventory'
      AND a.action IN ('create', 'update', 'delete')
      AND a.created_at >= p_from - interval '10 minutes'
      AND a.created_at < p_to + interval '10 minutes'
      AND (coalesce(a.new_values, a.old_values)->>'variant_id') IS NULL
  ),
  stream AS (
    SELECT e.branch_id, e.product_id, e.t, e.q_after - e.q_before AS inv_delta,
           0::numeric AS led_delta, e.user_id, e.q_before, e.q_after
    FROM inv_ev e
    WHERE e.q_after <> e.q_before
      AND (p_branch_id IS NULL OR e.branch_id = p_branch_id)
    UNION ALL
    SELECT s.branch_id, s.product_id, s.recorded_at, 0, s.quantity_change, s.adjusted_by, NULL, NULL
    FROM public.stock_adjustments s
    WHERE s.org_id = public.get_tenant_id()
      AND s.variant_id IS NULL
      AND (p_branch_id IS NULL OR s.branch_id = p_branch_id)
      AND s.recorded_at >= p_from - interval '10 minutes'
      AND s.recorded_at < p_to + interval '10 minutes'
  ),
  marked AS (
    SELECT st.*,
      CASE WHEN lag(st.t) OVER w IS NULL OR st.t - lag(st.t) OVER w > interval '2 minutes'
           THEN 1 ELSE 0 END AS starts
    FROM stream st
    WINDOW w AS (PARTITION BY st.branch_id, st.product_id ORDER BY st.t)
  ),
  numbered AS (
    SELECT m.*,
      sum(m.starts) OVER (PARTITION BY m.branch_id, m.product_id ORDER BY m.t
                          ROWS UNBOUNDED PRECEDING) AS burst
    FROM marked m
  ),
  bursts AS (
    SELECT n.branch_id, n.product_id, n.burst,
      min(n.t) FILTER (WHERE n.inv_delta <> 0) AS t0,
      min(n.t) AS first_t,
      sum(n.inv_delta) AS inv,
      sum(n.led_delta) AS led,
      -- Who changed the stock figure; failing that, who wrote the record.
      coalesce((array_agg(n.user_id ORDER BY n.t DESC) FILTER (WHERE n.inv_delta <> 0))[1],
               (array_agg(n.user_id ORDER BY n.t DESC) FILTER (WHERE n.led_delta <> 0))[1]) AS user_id,
      (array_agg(n.q_before ORDER BY n.t) FILTER (WHERE n.inv_delta <> 0))[1] AS q_before,
      (array_agg(n.q_after ORDER BY n.t DESC) FILTER (WHERE n.inv_delta <> 0))[1] AS q_after
    FROM numbered n
    GROUP BY n.branch_id, n.product_id, n.burst
  )
  SELECT 'record', s.id, s.branch_id, s.product_id, s.created_at, s.recorded_at, s.adjusted_by,
         public.stock_movement_kind(s.reason, s.notes, s.quantity_change),
         s.quantity_change, s.notes, NULL::numeric, NULL::numeric
  FROM public.stock_adjustments s
  WHERE s.org_id = public.get_tenant_id()
    AND s.variant_id IS NULL
    AND (p_branch_id IS NULL OR s.branch_id = p_branch_id)
    AND s.created_at >= p_from AND s.created_at < p_to
  UNION ALL
  SELECT 'unrecorded', NULL, b.branch_id, b.product_id, coalesce(b.t0, b.first_t), coalesce(b.t0, b.first_t),
         b.user_id, 'unrecorded', b.inv - b.led,
         CASE WHEN b.t0 IS NULL
           THEN 'Recorded, but the stock figure did not change'
           ELSE 'Stock changed with no record of why' END,
         b.q_before, b.q_after
  FROM bursts b
  WHERE b.inv <> b.led
    AND coalesce(b.t0, b.first_t) >= p_from
    AND coalesce(b.t0, b.first_t) < p_to;
$$;

COMMENT ON FUNCTION public.stock_movement_events(uuid, timestamptz, timestamptz) IS
  'Recorded stock movements dated in the window, plus stock changes with no matching record (kind unrecorded). Used by the stock movement reports (00100).';

-- ─── Shared guard ───────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.assert_can_view_stock_movement()
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_org_admin() THEN
    RAISE EXCEPTION 'Only owners and managers can see stock movement reports.';
  END IF;
END
$$;

-- ─── 1. Per product: opening → movements → closing ──────────────────────────
-- p_from / p_to are calendar days (p_to included) in the caller's time zone.

CREATE OR REPLACE FUNCTION public.report_stock_summary(
  p_branch_id uuid,
  p_from date,
  p_to date,
  p_tz text DEFAULT 'UTC'
)
RETURNS TABLE (
  product_id uuid,
  product_name text,
  category_id uuid,
  category_name text,
  unit text,
  cost_price numeric,
  is_active boolean,
  opening numeric,
  received numeric,
  sold numeric,
  returned numeric,
  lost numeric,
  found numeric,
  transfers numeric,
  other numeric,
  unrecorded numeric,
  closing numeric,
  stock_now numeric,
  sales_value numeric,
  movements integer
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_from timestamptz := p_from::timestamp AT TIME ZONE p_tz;
  v_to   timestamptz := (p_to + 1)::timestamp AT TIME ZONE p_tz;
BEGIN
  PERFORM public.assert_can_view_stock_movement();

  RETURN QUERY
  WITH ev AS (
    SELECT * FROM public.stock_movement_events(p_branch_id, v_from, greatest(v_to, now()) + interval '1 minute')
  ),
  per AS (
    SELECT e.product_id,
      coalesce(sum(e.quantity) FILTER (WHERE e.occurred_at >= v_to), 0) AS after_period,
      coalesce(sum(e.quantity) FILTER (WHERE e.occurred_at < v_to), 0) AS in_period,
      coalesce(sum(e.quantity) FILTER (WHERE e.occurred_at < v_to AND e.kind IN ('received', 'opening_stock', 'production_in')), 0) AS received,
      coalesce(-sum(e.quantity) FILTER (WHERE e.occurred_at < v_to AND e.kind IN ('sale', 'sale_corrected')), 0) AS sold,
      coalesce(sum(e.quantity) FILTER (WHERE e.occurred_at < v_to AND e.kind IN ('refund', 'sale_cancelled', 'customer_return')), 0) AS returned,
      coalesce(-sum(e.quantity) FILTER (WHERE e.occurred_at < v_to AND e.kind IN ('damage', 'theft', 'count_short')), 0) AS lost,
      coalesce(sum(e.quantity) FILTER (WHERE e.occurred_at < v_to AND e.kind IN ('count_over', 'till_shortfall')), 0) AS found,
      coalesce(sum(e.quantity) FILTER (WHERE e.occurred_at < v_to AND e.kind IN ('transfer_in', 'transfer_out', 'production_out')), 0) AS transfers,
      coalesce(sum(e.quantity) FILTER (WHERE e.occurred_at < v_to AND e.kind IN ('entry_mistake', 'cleared', 'other')), 0) AS other,
      coalesce(sum(e.quantity) FILTER (WHERE e.occurred_at < v_to AND e.kind = 'unrecorded'), 0) AS unrecorded,
      count(*) FILTER (WHERE e.occurred_at < v_to)::integer AS movements
    FROM ev e
    GROUP BY e.product_id
  ),
  cur AS (
    SELECT i.product_id, sum(i.quantity) AS qty
    FROM public.inventory i
    WHERE i.org_id = public.get_tenant_id()
      AND i.variant_id IS NULL
      AND (p_branch_id IS NULL OR i.branch_id = p_branch_id)
    GROUP BY i.product_id
  ),
  sales AS (
    SELECT l.product_id, sum(l.line_net - l.order_discount_share) AS value
    FROM public.report_sale_lines(p_branch_id, v_from, v_to) l
    GROUP BY l.product_id
  ),
  ids AS (
    SELECT cur.product_id FROM cur
    UNION
    SELECT per.product_id FROM per
  )
  SELECT
    p.id,
    p.name,
    p.category_id,
    c.name,
    p.unit,
    p.cost_price,
    p.is_active,
    coalesce(cur.qty, 0) - coalesce(per.after_period, 0) - coalesce(per.in_period, 0),
    coalesce(per.received, 0),
    coalesce(per.sold, 0),
    coalesce(per.returned, 0),
    coalesce(per.lost, 0),
    coalesce(per.found, 0),
    coalesce(per.transfers, 0),
    coalesce(per.other, 0),
    coalesce(per.unrecorded, 0),
    coalesce(cur.qty, 0) - coalesce(per.after_period, 0),
    coalesce(cur.qty, 0),
    coalesce(sales.value, 0),
    coalesce(per.movements, 0)
  FROM ids
  JOIN public.products p ON p.id = ids.product_id
  LEFT JOIN public.categories c ON c.id = p.category_id
  LEFT JOIN cur ON cur.product_id = ids.product_id
  LEFT JOIN per ON per.product_id = ids.product_id
  LEFT JOIN sales ON sales.product_id = ids.product_id
  ORDER BY p.name;
END
$$;

-- ─── 2. Day by day, for the whole shop, a category or one product ──────────

CREATE OR REPLACE FUNCTION public.report_stock_daily(
  p_branch_id uuid,
  p_from date,
  p_to date,
  p_tz text DEFAULT 'UTC',
  p_product_id uuid DEFAULT NULL,
  p_category_id uuid DEFAULT NULL
)
RETURNS TABLE (
  day date,
  opening numeric,
  received numeric,
  sold numeric,
  returned numeric,
  lost numeric,
  found numeric,
  transfers numeric,
  other numeric,
  unrecorded numeric,
  closing numeric,
  sales_count integer,
  sales_value numeric
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_from timestamptz := p_from::timestamp AT TIME ZONE p_tz;
  v_to   timestamptz := (p_to + 1)::timestamp AT TIME ZONE p_tz;
  v_now  numeric;
BEGIN
  PERFORM public.assert_can_view_stock_movement();

  IF p_to - p_from > 366 THEN
    RAISE EXCEPTION 'Pick a period of a year or less for the day-by-day view.';
  END IF;

  SELECT coalesce(sum(i.quantity), 0) INTO v_now
  FROM public.inventory i
  JOIN public.products p ON p.id = i.product_id
  WHERE i.org_id = public.get_tenant_id()
    AND i.variant_id IS NULL
    AND (p_branch_id IS NULL OR i.branch_id = p_branch_id)
    AND (p_product_id IS NULL OR i.product_id = p_product_id)
    AND (p_category_id IS NULL OR p.category_id = p_category_id);

  RETURN QUERY
  WITH ev AS (
    SELECT e.product_id, e.occurred_at, e.kind, e.quantity
    FROM public.stock_movement_events(p_branch_id, v_from, greatest(v_to, now()) + interval '1 minute') e
    JOIN public.products p ON p.id = e.product_id
    WHERE (p_product_id IS NULL OR e.product_id = p_product_id)
      AND (p_category_id IS NULL OR p.category_id = p_category_id)
  ),
  after_period AS (
    SELECT coalesce(sum(e.quantity), 0) AS qty FROM ev e WHERE e.occurred_at >= v_to
  ),
  days AS (
    SELECT d::date AS day FROM generate_series(p_from, p_to, interval '1 day') d
  ),
  per AS (
    SELECT (e.occurred_at AT TIME ZONE p_tz)::date AS day,
      sum(e.quantity) AS net,
      coalesce(sum(e.quantity) FILTER (WHERE e.kind IN ('received', 'opening_stock', 'production_in')), 0) AS received,
      coalesce(-sum(e.quantity) FILTER (WHERE e.kind IN ('sale', 'sale_corrected')), 0) AS sold,
      coalesce(sum(e.quantity) FILTER (WHERE e.kind IN ('refund', 'sale_cancelled', 'customer_return')), 0) AS returned,
      coalesce(-sum(e.quantity) FILTER (WHERE e.kind IN ('damage', 'theft', 'count_short')), 0) AS lost,
      coalesce(sum(e.quantity) FILTER (WHERE e.kind IN ('count_over', 'till_shortfall')), 0) AS found,
      coalesce(sum(e.quantity) FILTER (WHERE e.kind IN ('transfer_in', 'transfer_out', 'production_out')), 0) AS transfers,
      coalesce(sum(e.quantity) FILTER (WHERE e.kind IN ('entry_mistake', 'cleared', 'other')), 0) AS other,
      coalesce(sum(e.quantity) FILTER (WHERE e.kind = 'unrecorded'), 0) AS unrecorded
    FROM ev e
    WHERE e.occurred_at < v_to
    GROUP BY 1
  ),
  sales AS (
    SELECT (l.order_created_at AT TIME ZONE p_tz)::date AS day,
      count(DISTINCT l.order_id)::integer AS n,
      sum(l.line_net - l.order_discount_share) AS value
    FROM public.report_sale_lines(p_branch_id, v_from, v_to) l
    LEFT JOIN public.products p ON p.id = l.product_id
    WHERE (p_product_id IS NULL OR l.product_id = p_product_id)
      AND (p_category_id IS NULL OR p.category_id = p_category_id)
    GROUP BY 1
  ),
  joined AS (
    SELECT d.day, coalesce(per.net, 0) AS net, per.received, per.sold, per.returned, per.lost,
           per.found, per.transfers, per.other, per.unrecorded, sales.n, sales.value
    FROM days d
    LEFT JOIN per ON per.day = d.day
    LEFT JOIN sales ON sales.day = d.day
  ),
  running AS (
    SELECT j.*,
      (v_now - (SELECT a.qty FROM after_period a)) - coalesce(sum(j.net) OVER (ORDER BY j.day DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS closing
    FROM joined j
  )
  SELECT r.day, r.closing - r.net,
    coalesce(r.received, 0), coalesce(r.sold, 0), coalesce(r.returned, 0), coalesce(r.lost, 0),
    coalesce(r.found, 0), coalesce(r.transfers, 0), coalesce(r.other, 0), coalesce(r.unrecorded, 0),
    r.closing, coalesce(r.n, 0), coalesce(r.value, 0)
  FROM running r
  ORDER BY r.day;
END
$$;

-- ─── 3. Every movement, newest first, with the stock left after it ──────────

CREATE OR REPLACE FUNCTION public.report_stock_movements(
  p_branch_id uuid,
  p_from date,
  p_to date,
  p_tz text DEFAULT 'UTC',
  p_product_id uuid DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_user_id uuid DEFAULT NULL,
  p_kinds text[] DEFAULT NULL,
  p_limit integer DEFAULT 2000
)
RETURNS TABLE (
  id text,
  source text,
  occurred_at timestamptz,
  recorded_at timestamptz,
  product_id uuid,
  product_name text,
  category_name text,
  unit text,
  kind text,
  quantity numeric,
  balance_after numeric,
  user_id uuid,
  user_name text,
  user_role text,
  notes text,
  order_id uuid,
  qty_before numeric,
  qty_after numeric
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_from timestamptz := p_from::timestamp AT TIME ZONE p_tz;
  v_to   timestamptz := (p_to + 1)::timestamp AT TIME ZONE p_tz;
BEGIN
  PERFORM public.assert_can_view_stock_movement();

  RETURN QUERY
  WITH ev AS (
    SELECT e.*
    FROM public.stock_movement_events(p_branch_id, v_from, greatest(v_to, now()) + interval '1 minute') e
    JOIN public.products p ON p.id = e.product_id
    WHERE (p_product_id IS NULL OR e.product_id = p_product_id)
      AND (p_category_id IS NULL OR p.category_id = p_category_id)
  ),
  cur AS (
    SELECT i.product_id, sum(i.quantity) AS qty
    FROM public.inventory i
    WHERE i.org_id = public.get_tenant_id()
      AND i.variant_id IS NULL
      AND (p_branch_id IS NULL OR i.branch_id = p_branch_id)
    GROUP BY i.product_id
  ),
  closing AS (
    SELECT ids.product_id,
      coalesce(cur.qty, 0) - coalesce((SELECT sum(e.quantity) FROM ev e
                                       WHERE e.product_id = ids.product_id AND e.occurred_at >= v_to), 0) AS qty
    FROM (SELECT DISTINCT e.product_id FROM ev e WHERE e.occurred_at < v_to) ids
    LEFT JOIN cur ON cur.product_id = ids.product_id
  ),
  lines AS (
    SELECT e.*,
      cl.qty - coalesce(sum(e.quantity) OVER (
        PARTITION BY e.product_id
        ORDER BY e.occurred_at DESC, e.recorded_at DESC, e.ref_id DESC NULLS FIRST
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS balance_after
    FROM ev e
    JOIN closing cl ON cl.product_id = e.product_id
    WHERE e.occurred_at < v_to
  )
  SELECT
    coalesce(l.ref_id::text, 'u-' || l.product_id::text || '-' || extract(epoch FROM l.occurred_at)::text),
    l.source,
    l.occurred_at,
    l.recorded_at,
    l.product_id,
    p.name,
    c.name,
    p.unit,
    l.kind,
    l.quantity,
    l.balance_after,
    l.user_id,
    nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
    pr.role::text,
    l.notes,
    o.id,
    l.qty_before,
    l.qty_after
  FROM lines l
  JOIN public.products p ON p.id = l.product_id
  LEFT JOIN public.categories c ON c.id = p.category_id
  LEFT JOIN public.profiles pr ON pr.id = l.user_id
  LEFT JOIN LATERAL (
    SELECT od.id FROM public.orders od
    WHERE od.org_id = public.get_tenant_id()
      AND public.stock_movement_order_ref(l.notes) IS NOT NULL
      AND od.id::text LIKE public.stock_movement_order_ref(l.notes) || '%'
    LIMIT 1
  ) o ON true
  WHERE (p_user_id IS NULL OR l.user_id = p_user_id)
    AND (p_kinds IS NULL OR l.kind = ANY (p_kinds))
  ORDER BY l.occurred_at DESC, l.recorded_at DESC, l.ref_id DESC NULLS FIRST
  LIMIT greatest(1, least(coalesce(p_limit, 2000), 5000));
END
$$;

-- ─── 4. What each person did ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.report_staff_stock_activity(
  p_branch_id uuid,
  p_from date,
  p_to date,
  p_tz text DEFAULT 'UTC'
)
RETURNS TABLE (
  user_id uuid,
  user_name text,
  user_role text,
  sales_count integer,
  units_sold numeric,
  sales_value numeric,
  discounts_given numeric,
  cancelled_count integer,
  cancelled_value numeric,
  refund_count integer,
  refund_value numeric,
  edited_count integer,
  edited_reduction numeric,
  deleted_sales integer,
  loss_units numeric,
  loss_value numeric,
  removed_units numeric,
  added_units numeric,
  unrecorded_count integer,
  late_entries integer
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_from timestamptz := p_from::timestamp AT TIME ZONE p_tz;
  v_to   timestamptz := (p_to + 1)::timestamp AT TIME ZONE p_tz;
  v_org  uuid := public.get_tenant_id();
BEGIN
  PERFORM public.assert_can_view_stock_movement();

  RETURN QUERY
  WITH sales AS (
    SELECT o.cashier_id AS uid,
      count(*)::integer AS n,
      sum(o.total_amount) AS value,
      sum(o.discount_amount) AS disc
    FROM public.orders o
    WHERE o.org_id = v_org
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND o.status IN ('completed', 'refunded')
      AND o.created_at >= v_from AND o.created_at < v_to
    GROUP BY o.cashier_id
  ),
  units AS (
    SELECT o.cashier_id AS uid, sum(l.base_qty) AS units
    FROM public.report_sale_lines(p_branch_id, v_from, v_to) l
    JOIN public.orders o ON o.id = l.order_id
    GROUP BY o.cashier_id
  ),
  cancels AS (
    SELECT a.user_id AS uid, count(*)::integer AS n, sum((a.old_values->>'total_amount')::numeric) AS value
    FROM public.audit_logs a
    WHERE a.org_id = v_org AND a.entity_type = 'orders' AND a.action = 'update'
      AND a.new_values->>'status' = 'voided' AND a.old_values->>'status' IS DISTINCT FROM 'voided'
      AND (p_branch_id IS NULL OR (a.new_values->>'branch_id')::uuid = p_branch_id)
      AND a.created_at >= v_from AND a.created_at < v_to
    GROUP BY a.user_id
  ),
  refunds AS (
    SELECT (y.provider_data->>'refunded_by')::uuid AS uid,
      count(*)::integer AS n, sum(abs(y.amount)) AS value
    FROM public.payments y
    JOIN public.orders o ON o.id = y.order_id
    WHERE y.org_id = v_org AND y.status = 'refunded'
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND y.created_at >= v_from AND y.created_at < v_to
    GROUP BY 1
  ),
  edits AS (
    SELECT a.user_id AS uid, count(*)::integer AS n,
      sum(greatest(0, (a.old_values->>'total_amount')::numeric - (a.new_values->>'total_amount')::numeric)) AS reduction
    FROM public.audit_logs a
    WHERE a.org_id = v_org AND a.entity_type = 'orders' AND a.action = 'sale_edited'
      AND (p_branch_id IS NULL OR a.branch_id = p_branch_id)
      AND a.created_at >= v_from AND a.created_at < v_to
    GROUP BY a.user_id
  ),
  deletes AS (
    SELECT a.user_id AS uid, count(*)::integer AS n
    FROM public.audit_logs a
    WHERE a.org_id = v_org AND a.entity_type = 'orders' AND a.action = 'delete'
      AND (p_branch_id IS NULL OR (a.old_values->>'branch_id')::uuid = p_branch_id)
      AND a.created_at >= v_from AND a.created_at < v_to
    GROUP BY a.user_id
  ),
  moves AS (
    SELECT e.user_id AS uid,
      coalesce(-sum(e.quantity) FILTER (WHERE e.kind IN ('damage', 'theft', 'count_short')), 0) AS loss_units,
      coalesce(-sum(e.quantity * coalesce(p.cost_price, 0)) FILTER (WHERE e.kind IN ('damage', 'theft', 'count_short')), 0) AS loss_value,
      coalesce(-sum(e.quantity) FILTER (WHERE e.kind IN ('entry_mistake', 'cleared', 'other') AND e.quantity < 0), 0) AS removed,
      coalesce(sum(e.quantity) FILTER (WHERE e.kind IN ('received', 'opening_stock', 'count_over', 'customer_return', 'entry_mistake', 'other') AND e.quantity > 0), 0) AS added,
      count(*) FILTER (WHERE e.kind = 'unrecorded')::integer AS unrecorded,
      count(*) FILTER (WHERE e.source = 'record'
                         AND (e.recorded_at AT TIME ZONE p_tz)::date > (e.occurred_at AT TIME ZONE p_tz)::date)::integer AS late
    FROM public.stock_movement_events(p_branch_id, v_from, v_to) e
    LEFT JOIN public.products p ON p.id = e.product_id
    GROUP BY e.user_id
  ),
  everyone AS (
    SELECT uid FROM sales UNION SELECT uid FROM cancels UNION SELECT uid FROM refunds
    UNION SELECT uid FROM edits UNION SELECT uid FROM deletes UNION SELECT uid FROM moves
  )
  SELECT
    ev.uid,
    nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
    pr.role::text,
    coalesce(s.n, 0), coalesce(u.units, 0), coalesce(s.value, 0), coalesce(s.disc, 0),
    coalesce(c.n, 0), coalesce(c.value, 0),
    coalesce(r.n, 0), coalesce(r.value, 0),
    coalesce(ed.n, 0), coalesce(ed.reduction, 0),
    coalesce(d.n, 0),
    coalesce(m.loss_units, 0), coalesce(m.loss_value, 0),
    coalesce(m.removed, 0), coalesce(m.added, 0),
    coalesce(m.unrecorded, 0), coalesce(m.late, 0)
  FROM everyone ev
  LEFT JOIN public.profiles pr ON pr.id = ev.uid
  LEFT JOIN sales s ON s.uid IS NOT DISTINCT FROM ev.uid
  LEFT JOIN units u ON u.uid IS NOT DISTINCT FROM ev.uid
  LEFT JOIN cancels c ON c.uid IS NOT DISTINCT FROM ev.uid
  LEFT JOIN refunds r ON r.uid IS NOT DISTINCT FROM ev.uid
  LEFT JOIN edits ed ON ed.uid IS NOT DISTINCT FROM ev.uid
  LEFT JOIN deletes d ON d.uid IS NOT DISTINCT FROM ev.uid
  LEFT JOIN moves m ON m.uid IS NOT DISTINCT FROM ev.uid
  ORDER BY coalesce(s.value, 0) DESC, 2;
END
$$;

-- ─── 5. Things worth a closer look ──────────────────────────────────────────
--   high    stock changed with no record; sales or stock records deleted;
--           a completed sale corrected to a lower total
--   medium  losses; stock removed by hand; cancelled sales; refunds; other
--           sale corrections
--   low     the till sold more than the system had; entries made on a later
--           day than they are dated

CREATE OR REPLACE FUNCTION public.report_stock_flags(
  p_branch_id uuid,
  p_from date,
  p_to date,
  p_tz text DEFAULT 'UTC'
)
RETURNS TABLE (
  flag text,
  severity text,
  occurred_at timestamptz,
  recorded_at timestamptz,
  user_id uuid,
  user_name text,
  product_id uuid,
  product_name text,
  quantity numeric,
  value numeric,
  order_id uuid,
  detail text
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_from timestamptz := p_from::timestamp AT TIME ZONE p_tz;
  v_to   timestamptz := (p_to + 1)::timestamp AT TIME ZONE p_tz;
  v_org  uuid := public.get_tenant_id();
BEGIN
  PERFORM public.assert_can_view_stock_movement();

  RETURN QUERY
  WITH ev AS (
    SELECT * FROM public.stock_movement_events(p_branch_id, v_from, v_to)
  ),
  unrec AS (
    SELECT e.*, count(*) OVER (PARTITION BY e.user_id, (e.occurred_at AT TIME ZONE p_tz)::date) AS same_day
    FROM ev e WHERE e.kind = 'unrecorded'
  ),
  flags AS (
    -- Stock that changed with no record, or a record that changed nothing.
    SELECT 'unrecorded'::text AS flag, 'high'::text AS severity, e.occurred_at, e.recorded_at, e.user_id,
           e.product_id, e.quantity, NULL::numeric AS value, NULL::uuid AS order_id,
           CASE WHEN e.qty_before IS NULL
             THEN 'A stock change was recorded, but the stock figure didn''t move'
             ELSE format('Stock went from %s to %s with no record of why',
                         trim(to_char(e.qty_before, 'FM999999990.####'), '.'),
                         trim(to_char(e.qty_after, 'FM999999990.####'), '.')) END AS detail
    FROM unrec e WHERE e.same_day <= 5

    UNION ALL
    -- Many at once by the same person on the same day (a bulk delete,
    -- restore or import): one line, not hundreds.
    SELECT 'unrecorded', 'high', min(e.occurred_at), max(e.occurred_at), e.user_id,
           NULL, sum(e.quantity), NULL, NULL,
           format('%s stock changes with no record of why, across %s', count(*),
                  CASE WHEN count(DISTINCT e.product_id) = 1 THEN '1 product'
                       ELSE count(DISTINCT e.product_id) || ' products' END)
    FROM unrec e WHERE e.same_day > 5
    GROUP BY e.user_id, (e.occurred_at AT TIME ZONE p_tz)::date

    UNION ALL
    -- Recorded losses and stock taken off by hand.
    SELECT CASE WHEN e.kind IN ('damage', 'theft', 'count_short') THEN 'loss' ELSE 'removed' END,
           'medium', e.occurred_at, e.recorded_at, e.user_id, e.product_id, e.quantity,
           -e.quantity * nullif(p.cost_price, 0), NULL,
           CASE e.kind
             WHEN 'damage' THEN 'Recorded as damaged or expired'
             WHEN 'theft' THEN 'Recorded as missing or stolen'
             WHEN 'count_short' THEN 'A count found less than recorded'
             WHEN 'entry_mistake' THEN 'Taken off as an entry mistake'
             WHEN 'cleared' THEN 'Written off when the product stopped being tracked'
             ELSE 'Taken off by hand'
           END || coalesce(': ' || nullif(e.notes, ''), '')
    FROM ev e
    LEFT JOIN public.products p ON p.id = e.product_id
    WHERE e.source = 'record' AND e.quantity < 0
      AND e.kind IN ('damage', 'theft', 'count_short', 'entry_mistake', 'cleared', 'other')

    UNION ALL
    -- The till sold more than the system had: a delivery wasn't recorded,
    -- or the count is off.
    SELECT 'till_shortfall', 'low', e.occurred_at, e.recorded_at, e.user_id, e.product_id, e.quantity,
           NULL, NULL, 'Sold more than the system had in stock. A delivery may not have been recorded.'
    FROM ev e WHERE e.kind = 'till_shortfall'

    UNION ALL
    -- Entered on a later day than it is dated.
    SELECT 'late_entry', 'low', e.occurred_at, e.recorded_at, e.user_id, e.product_id, e.quantity,
           NULL, NULL, 'Entered on a later day than it is dated'
    FROM ev e
    WHERE e.source = 'record' AND e.kind NOT IN ('sale', 'till_shortfall')
      AND (e.recorded_at AT TIME ZONE p_tz)::date > (e.occurred_at AT TIME ZONE p_tz)::date

    UNION ALL
    -- Cancelled sales: who cancelled, and why.
    SELECT 'sale_cancelled', 'medium', a.created_at, a.created_at, a.user_id, NULL, NULL,
           (a.old_values->>'total_amount')::numeric, a.entity_id,
           'Sale cancelled' || coalesce(': ' || nullif(substring(a.new_values->>'notes' FROM 'Cancelled: ([^\n]*)$'), ''), '')
    FROM public.audit_logs a
    WHERE a.org_id = v_org AND a.entity_type = 'orders' AND a.action = 'update'
      AND a.new_values->>'status' = 'voided' AND a.old_values->>'status' IS DISTINCT FROM 'voided'
      AND (p_branch_id IS NULL OR (a.new_values->>'branch_id')::uuid = p_branch_id)
      AND a.created_at >= v_from AND a.created_at < v_to

    UNION ALL
    -- Refunds.
    SELECT 'refund', 'medium', y.created_at, y.created_at, (y.provider_data->>'refunded_by')::uuid, NULL, NULL,
           abs(y.amount), y.order_id,
           'Money refunded' || coalesce(': ' || nullif(y.provider_data->>'reason', ''), '')
    FROM public.payments y
    JOIN public.orders o ON o.id = y.order_id
    WHERE y.org_id = v_org AND y.status = 'refunded'
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND y.created_at >= v_from AND y.created_at < v_to

    UNION ALL
    -- Completed sales corrected afterwards.
    SELECT 'sale_edited',
           CASE WHEN (a.new_values->>'total_amount')::numeric < (a.old_values->>'total_amount')::numeric
                THEN 'high' ELSE 'medium' END,
           a.created_at, a.created_at, a.user_id, NULL, NULL,
           (a.old_values->>'total_amount')::numeric - (a.new_values->>'total_amount')::numeric,
           a.entity_id,
           format('Completed sale corrected: total GH₵ %s → GH₵ %s',
                  to_char((a.old_values->>'total_amount')::numeric, 'FM999999990.00'),
                  to_char((a.new_values->>'total_amount')::numeric, 'FM999999990.00'))
    FROM public.audit_logs a
    WHERE a.org_id = v_org AND a.entity_type = 'orders' AND a.action = 'sale_edited'
      AND (p_branch_id IS NULL OR a.branch_id = p_branch_id)
      AND a.created_at >= v_from AND a.created_at < v_to

    UNION ALL
    -- Sales deleted outright, one line per person per day.
    SELECT 'sales_deleted', 'high', min(a.created_at), max(a.created_at), a.user_id, NULL,
           count(*)::numeric, sum((a.old_values->>'total_amount')::numeric), NULL,
           CASE WHEN count(*) = 1 THEN '1 sale deleted' ELSE count(*) || ' sales deleted' END
    FROM public.audit_logs a
    WHERE a.org_id = v_org AND a.entity_type = 'orders' AND a.action = 'delete'
      AND (p_branch_id IS NULL OR (a.old_values->>'branch_id')::uuid = p_branch_id)
      AND a.created_at >= v_from AND a.created_at < v_to
    GROUP BY a.user_id, (a.created_at AT TIME ZONE p_tz)::date

    UNION ALL
    -- Stock movement records deleted, one line per person per day.
    SELECT 'records_deleted', 'high', min(a.created_at), max(a.created_at), a.user_id, NULL,
           count(*)::numeric, NULL, NULL,
           CASE WHEN count(*) = 1 THEN '1 stock movement record deleted'
                ELSE count(*) || ' stock movement records deleted' END
    FROM public.audit_logs a
    WHERE a.org_id = v_org AND a.entity_type = 'stock_adjustments' AND a.action = 'delete'
      AND (p_branch_id IS NULL OR (a.old_values->>'branch_id')::uuid = p_branch_id)
      AND a.created_at >= v_from AND a.created_at < v_to
    GROUP BY a.user_id, (a.created_at AT TIME ZONE p_tz)::date
  )
  SELECT f.flag, f.severity, f.occurred_at, f.recorded_at, f.user_id,
    nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
    f.product_id, p.name, f.quantity, f.value, f.order_id, f.detail
  FROM flags f
  LEFT JOIN public.profiles pr ON pr.id = f.user_id
  LEFT JOIN public.products p ON p.id = f.product_id
  ORDER BY CASE f.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, f.occurred_at DESC;
END
$$;

-- ─── Stock movement records are permanent ───────────────────────────────────
-- From the app or the API (the 'authenticated' role), a record can't be
-- deleted, and only an owner or manager can relabel one (reason and notes).
-- Database functions (transfers, stock takes, sale corrections, support
-- tools) run as their owner and are unaffected, and so are rows removed
-- along with their product or business (cascades run below the statement
-- that started them).

CREATE OR REPLACE FUNCTION public.tg_stock_adjustments_protect()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR pg_trigger_depth() > 1 THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Stock movement records can''t be deleted. Record a correction instead.';
  END IF;

  IF NEW.org_id IS DISTINCT FROM OLD.org_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.product_id IS DISTINCT FROM OLD.product_id
     OR NEW.variant_id IS DISTINCT FROM OLD.variant_id
     OR NEW.adjusted_by IS DISTINCT FROM OLD.adjusted_by
     OR NEW.quantity_change IS DISTINCT FROM OLD.quantity_change
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Stock movement records can''t be changed. Record a correction instead.';
  END IF;

  IF NOT public.is_org_admin() THEN
    RAISE EXCEPTION 'Only an owner or manager can relabel a stock movement.';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS stock_adjustments_protect ON public.stock_adjustments;
CREATE TRIGGER stock_adjustments_protect
  BEFORE UPDATE OR DELETE ON public.stock_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.tg_stock_adjustments_protect();

-- ─── Grants ─────────────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION public.stock_movement_events(uuid, timestamptz, timestamptz) FROM public, anon;
REVOKE ALL ON FUNCTION public.report_stock_summary(uuid, date, date, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.report_stock_daily(uuid, date, date, text, uuid, uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.report_stock_movements(uuid, date, date, text, uuid, uuid, uuid, text[], integer) FROM public, anon;
REVOKE ALL ON FUNCTION public.report_staff_stock_activity(uuid, date, date, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.report_stock_flags(uuid, date, date, text) FROM public, anon;

GRANT EXECUTE ON FUNCTION public.stock_movement_events(uuid, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_stock_summary(uuid, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_stock_daily(uuid, date, date, text, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_stock_movements(uuid, date, date, text, uuid, uuid, uuid, text[], integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_staff_stock_activity(uuid, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_stock_flags(uuid, date, date, text) TO authenticated;

COMMIT;
