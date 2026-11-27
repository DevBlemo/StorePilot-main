-- ============================================================================
-- STOREPILOT — AI Retrieval Aggregates
-- ─────────────────────────────────────────────────────────────────────────────
-- Tenant-scoped SQL aggregation functions consumed by the AI retrieval layer
-- (src/lib/ai/retrieval/*) and the copilot's read-only tools. Aggregating in
-- SQL keeps prompts small: the model sees summaries and bounded top-N lists,
-- never raw table dumps.
--
-- Every function is SECURITY INVOKER — RLS applies through the caller — and
-- additionally filters org_id = get_tenant_id() so the planner can use the
-- tenant indexes. All list outputs are LIMIT-capped.
-- ============================================================================

-- ─── SALES SUMMARY ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.ai_sales_summary(
  p_branch_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT id, status, subtotal, discount_amount, tax_amount, total_amount, created_at
    FROM public.orders
    WHERE org_id = public.get_tenant_id()
      AND branch_id = p_branch_id
      AND created_at >= p_from
      AND created_at < p_to
      AND status IN ('completed', 'refunded')
  )
  SELECT jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'completed_orders', (SELECT count(*) FROM scoped WHERE status = 'completed'),
    'revenue', COALESCE((SELECT sum(total_amount) FROM scoped WHERE status = 'completed'), 0),
    'avg_order_value', COALESCE((SELECT round(avg(total_amount), 2) FROM scoped WHERE status = 'completed'), 0),
    'refund_count', (SELECT count(*) FROM scoped WHERE status = 'refunded'),
    'refund_total', COALESCE((SELECT sum(total_amount) FROM scoped WHERE status = 'refunded'), 0),
    'discount_total', COALESCE((SELECT sum(discount_amount) FROM scoped WHERE status = 'completed'), 0),
    'tax_total', COALESCE((SELECT sum(tax_amount) FROM scoped WHERE status = 'completed'), 0),
    'payment_breakdown', COALESCE((
      SELECT jsonb_object_agg(method, amount_sum)
      FROM (
        SELECT p.method::text AS method, sum(p.amount) AS amount_sum
        FROM public.payments p
        JOIN scoped s ON s.id = p.order_id
        WHERE p.status = 'completed'
        GROUP BY p.method
      ) pb
    ), '{}'::jsonb),
    'orders_by_hour', COALESCE((
      SELECT jsonb_object_agg(hour_of_day, order_count)
      FROM (
        SELECT extract(hour FROM created_at)::int AS hour_of_day, count(*) AS order_count
        FROM scoped
        WHERE status = 'completed'
        GROUP BY 1
      ) hb
    ), '{}'::jsonb)
  );
$$;

-- ─── TOP PRODUCTS (revenue, profit, margin) ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.ai_top_products(
  p_branch_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_limit integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
  FROM (
    SELECT
      oi.product_id,
      oi.product_name,
      round(sum(oi.quantity), 2) AS units_sold,
      round(sum(oi.total_amount), 2) AS revenue,
      round(sum(oi.quantity * COALESCE(pr.cost_price, 0)), 2) AS cost,
      round(sum(oi.total_amount) - sum(oi.quantity * COALESCE(pr.cost_price, 0)), 2) AS profit,
      CASE WHEN sum(oi.total_amount) > 0
        THEN round((sum(oi.total_amount) - sum(oi.quantity * COALESCE(pr.cost_price, 0)))
                   / sum(oi.total_amount) * 100, 1)
        ELSE 0
      END AS margin_pct
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    LEFT JOIN public.products pr ON pr.id = oi.product_id
    WHERE o.org_id = public.get_tenant_id()
      AND o.branch_id = p_branch_id
      AND o.status = 'completed'
      AND o.created_at >= p_from
      AND o.created_at < p_to
    GROUP BY oi.product_id, oi.product_name
    ORDER BY revenue DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 25)
  ) t;
$$;

-- ─── INVENTORY HEALTH ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.ai_inventory_health(p_branch_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH inv AS (
    SELECT i.id, i.product_id, i.quantity, i.reorder_point, i.reorder_qty,
           p.name AS product_name, p.cost_price
    FROM public.inventory i
    JOIN public.products p ON p.id = i.product_id
    WHERE i.org_id = public.get_tenant_id()
      AND i.branch_id = p_branch_id
      AND p.is_active
      AND p.track_inventory
  )
  SELECT jsonb_build_object(
    'tracked_items', (SELECT count(*) FROM inv),
    'valuation_at_cost', COALESCE((SELECT round(sum(quantity * cost_price), 2) FROM inv), 0),
    'low_stock_count', (SELECT count(*) FROM inv WHERE quantity > 0 AND quantity <= reorder_point),
    'out_of_stock_count', (SELECT count(*) FROM inv WHERE quantity <= 0),
    'low_stock', COALESCE((
      SELECT jsonb_agg(to_jsonb(l))
      FROM (
        SELECT product_id, product_name, quantity, reorder_point, reorder_qty
        FROM inv
        WHERE quantity > 0 AND quantity <= reorder_point
        ORDER BY quantity / NULLIF(reorder_point, 0) ASC
        LIMIT 20
      ) l
    ), '[]'::jsonb),
    'out_of_stock', COALESCE((
      SELECT jsonb_agg(to_jsonb(o))
      FROM (
        SELECT product_id, product_name, reorder_qty
        FROM inv
        WHERE quantity <= 0
        ORDER BY product_name
        LIMIT 20
      ) o
    ), '[]'::jsonb),
    'expiring_within_30d', COALESCE((
      SELECT jsonb_agg(to_jsonb(e))
      FROM (
        SELECT inv.product_id, inv.product_name, b.batch_number,
               b.quantity AS batch_quantity, b.expiry_date
        FROM public.inventory_batches b
        JOIN inv ON inv.id = b.inventory_id
        WHERE b.quantity > 0
          AND b.expiry_date IS NOT NULL
          AND b.expiry_date <= (now() + interval '30 days')::date
        ORDER BY b.expiry_date ASC
        LIMIT 20
      ) e
    ), '[]'::jsonb)
  );
$$;

-- ─── SLOW MOVERS / DEAD STOCK ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.ai_slow_movers(
  p_branch_id uuid,
  p_days integer DEFAULT 60,
  p_limit integer DEFAULT 15
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
  FROM (
    SELECT
      p.id AS product_id,
      p.name AS product_name,
      round(i.quantity, 2) AS quantity_on_hand,
      round(i.quantity * p.cost_price, 2) AS value_at_cost,
      COALESCE(round(s.units_sold_window, 2), 0) AS units_sold_window,
      s.last_sold_at
    FROM public.inventory i
    JOIN public.products p ON p.id = i.product_id
    LEFT JOIN LATERAL (
      SELECT
        sum(oi.quantity) FILTER (
          WHERE o.created_at >= now() - make_interval(days => p_days)
        ) AS units_sold_window,
        max(o.created_at) AS last_sold_at
      FROM public.order_items oi
      JOIN public.orders o ON o.id = oi.order_id
      WHERE oi.product_id = i.product_id
        AND o.branch_id = i.branch_id
        AND o.status = 'completed'
        AND o.created_at >= now() - interval '365 days'
    ) s ON true
    WHERE i.org_id = public.get_tenant_id()
      AND i.branch_id = p_branch_id
      AND i.quantity > 0
      AND p.is_active
      AND p.track_inventory
    ORDER BY COALESCE(s.units_sold_window, 0) ASC, value_at_cost DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 25)
  ) t;
$$;

-- ─── CATEGORY PRICE / MARGIN STATS ──────────────────────────────────────────
-- Grounds the Product AI's price-range suggestions in the org's own catalog.

CREATE OR REPLACE FUNCTION public.ai_category_stats(p_branch_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
  FROM (
    SELECT
      c.id AS category_id,
      c.name AS category_name,
      count(p.id) AS product_count,
      round(min(p.base_price), 2) AS min_price,
      round((percentile_cont(0.5) WITHIN GROUP (ORDER BY p.base_price))::numeric, 2) AS median_price,
      round(max(p.base_price), 2) AS max_price,
      round(avg(
        CASE WHEN p.base_price > 0 AND p.cost_price > 0
          THEN (p.base_price - p.cost_price) / p.base_price * 100
        END
      )::numeric, 1) AS avg_margin_pct
    FROM public.categories c
    JOIN public.products p
      ON p.category_id = c.id
     AND p.is_active
     AND p.branch_id = p_branch_id
    WHERE c.org_id = public.get_tenant_id()
    GROUP BY c.id, c.name
    ORDER BY product_count DESC
    LIMIT 30
  ) t;
$$;

-- ─── GRANTS ─────────────────────────────────────────────────────────────────

GRANT EXECUTE ON FUNCTION public.ai_sales_summary(uuid, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_top_products(uuid, timestamptz, timestamptz, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_inventory_health(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_slow_movers(uuid, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_category_stats(uuid) TO authenticated;
