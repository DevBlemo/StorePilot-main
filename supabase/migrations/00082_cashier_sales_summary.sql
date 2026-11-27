-- ============================================================================
-- STOREPILOT — Cashier sales summary for the till
-- ─────────────────────────────────────────────────────────────────────────────
-- The terminal is where a cashier spends their whole shift, and until now it
-- told them nothing about how that shift was going. This backs a "my sales"
-- panel: takings, transaction count, average sale, what came in by which
-- payment method, refunds, and units moved — for one cashier over one period.
--
-- Why an RPC rather than fetching the orders and adding them up on the client:
-- PostgREST has no SUM, so the till would have to pull every order row for the
-- window just to total it. Over 30 days that is thousands of rows plus their
-- payments, on a device that is often on a phone connection and whose one job
-- is to stay fast while someone is queueing. The aggregate is a few hundred
-- bytes and Postgres is already indexed for it.
--
-- SECURITY INVOKER, deliberately. RLS on orders/payments already scopes reads
-- to the tenant, so this returns an aggregate over exactly the rows the caller
-- could have selected and totalled by hand — no new visibility, and no
-- SECURITY DEFINER surface to get wrong.
--
-- p_cashier_id is a parameter rather than auth.uid() because the till runs a
-- device session (the owner) with a cashier PIN'd in on top; auth.uid() is
-- frequently not the person whose sales are being shown.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cashier_sales_summary(
  p_cashier_id uuid,
  p_branch_id  uuid,
  p_from       timestamptz,
  p_to         timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT o.id, o.total_amount, o.discount_amount, o.tax_amount, o.created_at,
           o.customer_id
    FROM public.orders o
    WHERE o.cashier_id = p_cashier_id
      AND o.status = 'completed'
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      -- NULL p_from means "all time"; the till passes it for that tab.
      AND (p_from IS NULL OR o.created_at >= p_from)
      AND (p_to   IS NULL OR o.created_at <  p_to)
  ),
  -- Refunds are payment rows, not orders: a partially refunded order is still
  -- a completed sale. Counting them as negative revenue here would double-
  -- count against the order totals above, so they are reported separately.
  refunds AS (
    SELECT COALESCE(sum(-p.amount), 0) AS amount, count(*) AS cnt
    FROM public.payments p
    JOIN public.orders o ON o.id = p.order_id
    WHERE o.cashier_id = p_cashier_id
      AND p.status = 'refunded'
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND (p_from IS NULL OR p.created_at >= p_from)
      AND (p_to   IS NULL OR p.created_at <  p_to)
  ),
  by_method AS (
    SELECT p.method::text AS method,
           COALESCE(sum(p.amount), 0) AS amount,
           count(*) AS cnt
    FROM public.payments p
    JOIN scoped s ON s.id = p.order_id
    WHERE p.status = 'completed'
    GROUP BY p.method
  ),
  -- Base units, so a box of four counts as four. Matches every other
  -- units-sold figure in the app since 00080.
  units AS (
    SELECT COALESCE(sum(oi.base_quantity), 0) AS qty
    FROM public.order_items oi
    JOIN scoped s ON s.id = oi.order_id
  )
  SELECT jsonb_build_object(
    'total_sales',   COALESCE((SELECT round(sum(total_amount), 2) FROM scoped), 0),
    'order_count',   (SELECT count(*) FROM scoped),
    'avg_order',     COALESCE((SELECT round(avg(total_amount), 2) FROM scoped), 0),
    'total_discount',COALESCE((SELECT round(sum(discount_amount), 2) FROM scoped), 0),
    'total_tax',     COALESCE((SELECT round(sum(tax_amount), 2) FROM scoped), 0),
    'units_sold',    COALESCE((SELECT round(qty, 2) FROM units), 0),
    'customers',     (SELECT count(DISTINCT customer_id) FROM scoped WHERE customer_id IS NOT NULL),
    'refund_total',  (SELECT round(amount, 2) FROM refunds),
    'refund_count',  (SELECT cnt FROM refunds),
    'first_sale_at', (SELECT min(created_at) FROM scoped),
    'last_sale_at',  (SELECT max(created_at) FROM scoped),
    'by_method',     COALESCE(
                       (SELECT jsonb_agg(jsonb_build_object(
                          'method', method, 'amount', round(amount, 2), 'count', cnt
                        ) ORDER BY amount DESC) FROM by_method),
                       '[]'::jsonb
                     )
  );
$$;

COMMENT ON FUNCTION public.cashier_sales_summary(uuid, uuid, timestamptz, timestamptz) IS
  'Till-side sales overview for one cashier over a period. NULL p_from/p_to means unbounded (all time); NULL p_branch_id means every branch. Refunds are reported separately rather than netted off, because a partly refunded order is still a completed sale.';

GRANT EXECUTE ON FUNCTION public.cashier_sales_summary(uuid, uuid, timestamptz, timestamptz) TO authenticated;

-- Orders are already indexed by branch and created_at; the till additionally
-- filters by cashier every few seconds while the panel is open.
CREATE INDEX IF NOT EXISTS orders_cashier_created_idx
  ON public.orders (cashier_id, created_at DESC);
