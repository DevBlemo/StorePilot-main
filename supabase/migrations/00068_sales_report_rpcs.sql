-- ============================================================================
-- STOREPILOT — Sales report aggregates (UI-facing)
-- ─────────────────────────────────────────────────────────────────────────────
-- Server-side aggregation for the Sales module's report pages (by category,
-- by payment type, discounts, taxes). Follows the 00065 ai_* skeleton with
-- one deliberate divergence: p_branch_id is NULLABLE — NULL = "All Branches".
-- SECURITY INVOKER keeps RLS in force through the caller; the explicit
-- org_id = get_tenant_id() filter is an index hint + belt-and-braces.
-- Ranges are half-open: created_at >= p_from AND created_at < p_to.
--
-- Status-scoping policy (keep consistent with src/hooks/use-reports.ts so
-- report pages agree with the landing summary):
--   by category  → completed only (fully-refunded orders drop out; partial
--                  refunds can't be netted per-item — no item-level record)
--   by payment   → orders completed+refunded; gross = positive completed
--                  payment rows; refunded = |negative refunded rows|;
--                  net = gross − refunded. Refunds attribute to the ORIGINAL
--                  order's date, not the refund date.
--   discounts    → completed only (matches useSummaryStats.totalDiscount)
--   taxes        → totals from completed only (fully-refunded self-nets);
--                  refunded_order_tax is informational; partial refunds do
--                  not adjust tax (refund payments carry no tax split)
--
-- Money caveats encoded here: order_items.total_amount is tax-EXCLUSIVE
-- (qty × unit_price − discount) while orders.total_amount is tax-inclusive;
-- cost uses products.cost_price (CURRENT cost, not a sale-time snapshot).
-- ============================================================================

-- ─── SALES BY CATEGORY ──────────────────────────────────────────────────────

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
      round(sum(oi.quantity), 2)                  AS units,
      round(sum(oi.total_amount), 2)              AS revenue,
      round(sum(oi.quantity * COALESCE(pr.cost_price, 0)), 2) AS cost,
      round(sum(oi.total_amount)
            - sum(oi.quantity * COALESCE(pr.cost_price, 0)), 2) AS profit,
      CASE WHEN sum(oi.total_amount) > 0
        THEN round((sum(oi.total_amount)
                    - sum(oi.quantity * COALESCE(pr.cost_price, 0)))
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

-- ─── SALES BY PAYMENT TYPE ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.report_sales_by_payment(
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
  WITH scoped_orders AS (
    SELECT o.id
    FROM public.orders o
    WHERE o.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND o.status IN ('completed', 'refunded')
      AND o.created_at >= p_from AND o.created_at < p_to
  ),
  pay AS (
    SELECT
      p.method::text AS method,
      COALESCE(sum(p.amount) FILTER (WHERE p.status = 'completed' AND p.amount > 0), 0) AS gross,
      count(*)       FILTER (WHERE p.status = 'completed' AND p.amount > 0)             AS transaction_count,
      abs(COALESCE(sum(p.amount) FILTER (WHERE p.status = 'refunded' AND p.amount < 0), 0)) AS refunded,
      count(*)       FILTER (WHERE p.status = 'refunded' AND p.amount < 0)              AS refund_count
    FROM public.payments p
    JOIN scoped_orders s ON s.id = p.order_id
    GROUP BY p.method
  )
  SELECT jsonb_build_object(
    'methods', COALESCE((
      SELECT jsonb_agg(to_jsonb(m) ORDER BY m.gross DESC)
      FROM (
        SELECT method,
               round(gross, 2)            AS gross,
               round(refunded, 2)         AS refunded,
               round(gross - refunded, 2) AS net,
               transaction_count,
               refund_count
        FROM pay
      ) m
    ), '[]'::jsonb),
    'totals', COALESCE((
      SELECT jsonb_build_object(
        'gross',             round(sum(gross), 2),
        'refunded',          round(sum(refunded), 2),
        'net',               round(sum(gross) - sum(refunded), 2),
        'transaction_count', sum(transaction_count),
        'refund_count',      sum(refund_count)
      ) FROM pay
    ), jsonb_build_object(
      'gross', 0, 'refunded', 0, 'net', 0,
      'transaction_count', 0, 'refund_count', 0
    ))
  );
$$;

-- ─── DISCOUNTS ──────────────────────────────────────────────────────────────
-- orders.discount_amount already includes item-level discounts (checkout
-- sums item + order discounts). gross_sales = subtotal (pre-discount,
-- pre-tax). No promotion attribution: the schema records no promo linkage
-- on orders/order_items.

CREATE OR REPLACE FUNCTION public.report_discounts(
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
    SELECT o.id, o.created_at, o.cashier_id,
           o.subtotal, o.discount_amount, o.total_amount
    FROM public.orders o
    WHERE o.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND o.status = 'completed'
      AND o.created_at >= p_from AND o.created_at < p_to
  )
  SELECT jsonb_build_object(
    'totals', (
      SELECT jsonb_build_object(
        'discount_total',         round(COALESCE(sum(discount_amount), 0), 2),
        'discounted_order_count', count(*) FILTER (WHERE discount_amount > 0),
        'order_count',            count(*),
        'gross_sales',            round(COALESCE(sum(subtotal), 0), 2),
        'discount_pct_of_gross',  CASE WHEN COALESCE(sum(subtotal), 0) > 0
            THEN round(COALESCE(sum(discount_amount), 0) / sum(subtotal) * 100, 2)
            ELSE 0 END,
        'avg_discount',           CASE WHEN count(*) FILTER (WHERE discount_amount > 0) > 0
            THEN round(sum(discount_amount)
                       / (count(*) FILTER (WHERE discount_amount > 0)), 2)
            ELSE 0 END
      ) FROM scoped
    ),
    'by_day', COALESCE((
      SELECT jsonb_agg(to_jsonb(d) ORDER BY d.day)
      FROM (
        SELECT (created_at AT TIME ZONE 'utc')::date::text AS day,
               round(sum(discount_amount), 2)              AS discount_total,
               count(*) FILTER (WHERE discount_amount > 0) AS discounted_orders
        FROM scoped
        GROUP BY 1
        LIMIT 400
      ) d
    ), '[]'::jsonb),
    'by_cashier', COALESCE((
      SELECT jsonb_agg(to_jsonb(csh) ORDER BY csh.discount_total DESC)
      FROM (
        SELECT s.cashier_id,
               COALESCE(NULLIF(trim(concat(pf.first_name, ' ', pf.last_name)), ''), 'Unknown') AS cashier_name,
               round(sum(s.discount_amount), 2)              AS discount_total,
               count(*) FILTER (WHERE s.discount_amount > 0) AS discounted_orders,
               count(*)                                      AS total_orders
        FROM scoped s
        LEFT JOIN public.profiles pf ON pf.id = s.cashier_id
        GROUP BY s.cashier_id, pf.first_name, pf.last_name
        ORDER BY sum(s.discount_amount) DESC
        LIMIT 50
      ) csh
    ), '[]'::jsonb),
    'top_orders', COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.discount_amount DESC)
      FROM (
        SELECT s.id, s.created_at,
               round(s.total_amount, 2)    AS total_amount,
               round(s.discount_amount, 2) AS discount_amount,
               COALESCE(NULLIF(trim(concat(pf.first_name, ' ', pf.last_name)), ''), 'Unknown') AS cashier_name
        FROM scoped s
        LEFT JOIN public.profiles pf ON pf.id = s.cashier_id
        WHERE s.discount_amount > 0
        ORDER BY s.discount_amount DESC
        LIMIT 20
      ) t
    ), '[]'::jsonb)
  );
$$;

-- ─── TAXES ──────────────────────────────────────────────────────────────────
-- by_rate groups items by products.tax_rate — the CURRENT rate, a best-effort
-- proxy (order_items.tax_amount is the true snapshot but stores no rate).
-- Deleted/unknown products fall into the 0-rate bucket via COALESCE.

CREATE OR REPLACE FUNCTION public.report_taxes(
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
    SELECT o.id, o.created_at, o.status, o.tax_amount, o.total_amount
    FROM public.orders o
    WHERE o.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND o.status IN ('completed', 'refunded')
      AND o.created_at >= p_from AND o.created_at < p_to
  ),
  completed AS (SELECT * FROM scoped WHERE status = 'completed')
  SELECT jsonb_build_object(
    'totals', (
      SELECT jsonb_build_object(
        'tax_collected',       round(COALESCE(sum(tax_amount), 0), 2),
        'taxable_revenue',     round(COALESCE(sum(total_amount - tax_amount)
                                     FILTER (WHERE tax_amount > 0), 0), 2),
        'non_taxable_revenue', round(COALESCE(sum(total_amount)
                                     FILTER (WHERE tax_amount = 0), 0), 2),
        'taxed_order_count',   count(*) FILTER (WHERE tax_amount > 0),
        'order_count',         count(*),
        'refunded_order_tax',  (SELECT round(COALESCE(sum(tax_amount), 0), 2)
                                FROM scoped WHERE status = 'refunded')
      ) FROM completed
    ),
    'by_day', COALESCE((
      SELECT jsonb_agg(to_jsonb(d) ORDER BY d.day)
      FROM (
        SELECT (created_at AT TIME ZONE 'utc')::date::text AS day,
               round(sum(tax_amount), 2) AS tax_collected
        FROM completed
        GROUP BY 1
        LIMIT 400
      ) d
    ), '[]'::jsonb),
    'by_rate', COALESCE((
      SELECT jsonb_agg(to_jsonb(r) ORDER BY r.tax_collected DESC)
      FROM (
        SELECT COALESCE(pr.tax_rate, 0)::numeric AS tax_rate,
               round(sum(oi.tax_amount), 2)      AS tax_collected,
               round(sum(oi.total_amount), 2)    AS net_sales,
               round(sum(oi.quantity), 2)        AS units
        FROM public.order_items oi
        JOIN completed c ON c.id = oi.order_id
        LEFT JOIN public.products pr ON pr.id = oi.product_id
        GROUP BY COALESCE(pr.tax_rate, 0)
        ORDER BY sum(oi.tax_amount) DESC
        LIMIT 50
      ) r
    ), '[]'::jsonb)
  );
$$;

-- ─── GRANTS ─────────────────────────────────────────────────────────────────

GRANT EXECUTE ON FUNCTION public.report_sales_by_category(uuid, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_sales_by_payment(uuid, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_discounts(uuid, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_taxes(uuid, timestamptz, timestamptz) TO authenticated;
