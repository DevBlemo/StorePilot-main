-- ============================================================================
-- STOREPILOT — Report RPCs: count and cost in BASE units
-- ─────────────────────────────────────────────────────────────────────────────
-- Follow-on to 00080. Three SQL report functions were written when every
-- order line was denominated in the product's own unit, so they could sum
-- `order_items.quantity` and multiply it by `products.cost_price` directly.
--
-- With pack sizes that arithmetic is wrong in two ways:
--
--   COGS is understated. cost_price is the cost of ONE BASE unit, so a line
--   selling 2 Boxes of 4 costs 8 base units — not 2. Left alone, every pack
--   sale reports roughly `factor`× the margin it actually earned, and the
--   error is invisible because the revenue side is right.
--
--   Units sold stops being addable. "3" means three packets on one line and
--   three boxes on the next, so the total is a mix of incompatible things.
--
-- Both are fixed by reading `base_quantity`, the column 00080 generates as
-- quantity * unit_factor. For every line written before pack sizes existed
-- unit_factor is 1, so base_quantity equals quantity and no historical figure
-- moves — these functions return exactly what they returned yesterday for
-- every org that doesn't use packs.
--
-- The matching client-side reports (src/hooks/use-reports.ts) were corrected
-- in the same change; this brings the SQL half in line so the two can't
-- disagree about the same period.
--
-- Bodies are otherwise verbatim from 00068 / 00065.
-- ============================================================================

-- ─── SALES BY CATEGORY (00068) ──────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.report_sales_by_category(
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
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
  FROM (
    SELECT
      COALESCE(c.id::text, 'uncategorized')       AS category_id,
      COALESCE(c.name, 'Uncategorized')           AS category_name,
      round(sum(oi.base_quantity), 2)             AS units,
      round(sum(oi.total_amount), 2)              AS revenue,
      round(sum(oi.base_quantity * COALESCE(pr.cost_price, 0)), 2) AS cost,
      round(sum(oi.total_amount)
            - sum(oi.base_quantity * COALESCE(pr.cost_price, 0)), 2) AS profit,
      CASE WHEN sum(oi.total_amount) > 0
        THEN round((sum(oi.total_amount)
                    - sum(oi.base_quantity * COALESCE(pr.cost_price, 0)))
                   / sum(oi.total_amount) * 100, 1)
        ELSE 0 END                                AS margin_pct,
      count(DISTINCT o.id)                        AS order_count
    FROM public.order_items oi
    JOIN public.orders o    ON o.id = oi.order_id
    LEFT JOIN public.products pr ON pr.id = oi.product_id
    LEFT JOIN public.categories c ON c.id = pr.category_id
    WHERE o.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND o.status = 'completed'
      AND o.created_at >= p_from AND o.created_at < p_to
    GROUP BY c.id, c.name
    ORDER BY revenue DESC
    LIMIT 100
  ) t;
$$;

COMMENT ON FUNCTION public.report_sales_by_category(uuid, timestamptz, timestamptz) IS
  'Sales grouped by category. units and cost are in BASE units so pack and loose sales of the same product add up.';

-- ─── AI: TOP PRODUCTS (00065) ───────────────────────────────────────────────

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
      round(sum(oi.base_quantity), 2) AS units_sold,
      round(sum(oi.total_amount), 2) AS revenue,
      round(sum(oi.base_quantity * COALESCE(pr.cost_price, 0)), 2) AS cost,
      round(sum(oi.total_amount) - sum(oi.base_quantity * COALESCE(pr.cost_price, 0)), 2) AS profit,
      CASE WHEN sum(oi.total_amount) > 0
        THEN round((sum(oi.total_amount) - sum(oi.base_quantity * COALESCE(pr.cost_price, 0)))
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

COMMENT ON FUNCTION public.ai_top_products(uuid, timestamptz, timestamptz, integer) IS
  'Best sellers for the AI copilot. units_sold and cost are in BASE units — feeding the model a mix of boxes and singles would have it reason about incomparable numbers.';

-- ─── AI: SLOW MOVERS (00065) ────────────────────────────────────────────────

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
        -- Base units, so this is directly comparable with quantity_on_hand
        -- above. Comparing boxes sold against singles on the shelf is what
        -- would make a fast-moving pharmacy line look like dead stock.
        sum(oi.base_quantity) FILTER (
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

COMMENT ON FUNCTION public.ai_slow_movers(uuid, integer, integer) IS
  'Dead-stock candidates. units_sold_window is in BASE units so it is comparable with quantity_on_hand.';

-- CREATE OR REPLACE preserves existing grants, but restating them keeps this
-- file readable on its own and costs nothing if they're already there.
GRANT EXECUTE ON FUNCTION public.report_sales_by_category(uuid, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_top_products(uuid, timestamptz, timestamptz, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_slow_movers(uuid, integer, integer) TO authenticated;
