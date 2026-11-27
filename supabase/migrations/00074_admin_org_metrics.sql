-- ─────────────────────────────────────────────────────────────────────────
-- Admin-callable organisation metrics.
--
-- WHY THIS EXISTS
--
-- Every existing report function (report_discounts, report_sales_by_payment,
-- report_taxes, report_sales_by_category, ai_sales_summary) runs as INVOKER
-- and resolves its organisation from get_tenant_id() — the *caller's own*
-- tenancy. A platform admin has no tenant org, so all of them return nothing
-- for an admin no matter which organisation is on screen. There is no
-- parameter to aim them at a target org, which is the structural reason the
-- admin dashboard shows none of the figures the tenant sees.
--
-- This adds one function that takes the org explicitly and gates on
-- is_platform_admin() instead of tenancy.
--
-- SECURITY DEFINER is required and safe here for a specific reason: the
-- function must read a tenant's rows while the caller belongs to no tenant,
-- and the first statement refuses anyone who is not a platform admin. The
-- search_path is pinned so a caller cannot shadow the tables it reads.
--
-- ON DUPLICATION
--
-- These figures are defined here rather than recomputed in TypeScript so the
-- admin and the tenant cannot drift apart. Two dashboards quoting different
-- revenue for the same day is worse than one of them not quoting it at all —
-- once the numbers disagree, neither can be trusted, and support conversations
-- become arguments about which screen is lying.
-- ─────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_org_metrics(
  p_org_id uuid,
  p_from   timestamptz DEFAULT (now() - interval '30 days'),
  p_to     timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sales    jsonb;
  v_refunds  jsonb;
  v_catalog  jsonb;
  v_stock    jsonb;
  v_people   jsonb;
  v_money    jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'admin_org_metrics: not a platform admin'
      USING ERRCODE = '42501';
  END IF;

  -- ── Sales ──
  -- Completed only. A draft or voided order is not revenue, and counting
  -- refunded orders here would report money the business gave back.
  SELECT jsonb_build_object(
    'order_count',      count(*),
    'total_revenue',    COALESCE(sum(o.total_amount), 0),
    'subtotal',         COALESCE(sum(o.subtotal), 0),
    'discounts',        COALESCE(sum(o.discount_amount), 0),
    'tax',              COALESCE(sum(o.tax_amount), 0),
    'avg_order_value',  CASE WHEN count(*) > 0
                             THEN round(COALESCE(sum(o.total_amount), 0) / count(*), 2)
                             ELSE 0 END,
    'items_sold',       COALESCE((
                          SELECT sum(oi.quantity)
                          FROM public.order_items oi
                          JOIN public.orders o2 ON o2.id = oi.order_id
                          WHERE o2.org_id = p_org_id
                            AND o2.status = 'completed'
                            AND o2.created_at >= p_from AND o2.created_at <= p_to
                        ), 0)
  )
  INTO v_sales
  FROM public.orders o
  WHERE o.org_id = p_org_id
    AND o.status = 'completed'
    AND o.created_at >= p_from AND o.created_at <= p_to;

  -- ── Refunds and voids ──
  -- Kept apart from revenue rather than netted into it: "took 10,000 and
  -- refunded 2,000" and "took 8,000" are the same net figure and very
  -- different situations, and only the first is worth a support call.
  SELECT jsonb_build_object(
    'refunded_orders',  count(*) FILTER (WHERE o.status = 'refunded'),
    'refunded_value',   COALESCE(sum(o.total_amount) FILTER (WHERE o.status = 'refunded'), 0),
    'voided_orders',    count(*) FILTER (WHERE o.status = 'voided'),
    'draft_orders',     count(*) FILTER (WHERE o.status = 'draft'),
    'refunded_payments', COALESCE((
                          SELECT count(*) FROM public.payments p
                          WHERE p.org_id = p_org_id AND p.status = 'refunded'
                            AND p.created_at >= p_from AND p.created_at <= p_to
                        ), 0)
  )
  INTO v_refunds
  FROM public.orders o
  WHERE o.org_id = p_org_id
    AND o.created_at >= p_from AND o.created_at <= p_to;

  -- ── Catalogue ──
  SELECT jsonb_build_object(
    'products_total',   count(*),
    'products_active',  count(*) FILTER (WHERE p.is_active),
    'products_tracked', count(*) FILTER (WHERE p.is_active AND p.track_inventory)
  )
  INTO v_catalog
  FROM public.products p
  WHERE p.org_id = p_org_id;

  -- ── Stock ──
  -- Point-in-time, so deliberately not filtered by the date range: what is
  -- on the shelf now does not belong to a reporting window.
  SELECT jsonb_build_object(
    'inventory_lines',  count(*),
    'total_units',      COALESCE(sum(i.quantity), 0),
    'stock_value_cost', COALESCE(sum(i.quantity * pr.cost_price), 0),
    'out_of_stock',     count(*) FILTER (WHERE i.quantity <= 0),
    'low_stock',        count(*) FILTER (WHERE i.quantity > 0 AND i.quantity <= i.reorder_point)
  )
  INTO v_stock
  FROM public.inventory i
  JOIN public.products pr ON pr.id = i.product_id
  WHERE i.org_id = p_org_id;

  -- ── People ──
  SELECT jsonb_build_object(
    'customers',  (SELECT count(*) FROM public.customers c
                    WHERE c.org_id = p_org_id AND c.deleted_at IS NULL),
    'staff',      (SELECT count(*) FROM public.profiles pf WHERE pf.org_id = p_org_id),
    'branches',   (SELECT count(*) FROM public.branches b WHERE b.org_id = p_org_id),
    'open_shifts',(SELECT count(*) FROM public.shifts s
                    WHERE s.org_id = p_org_id AND s.closed_at IS NULL)
  )
  INTO v_people;

  -- ── Money in and owed ──
  SELECT jsonb_build_object(
    'payments_settled', COALESCE(sum(p.amount) FILTER (WHERE p.status = 'completed'), 0),
    'payments_count',   count(*) FILTER (WHERE p.status = 'completed'),
    'by_method',        COALESCE((
                          SELECT jsonb_object_agg(m.method, m.total)
                          FROM (
                            SELECT p2.method::text AS method, sum(p2.amount) AS total
                            FROM public.payments p2
                            WHERE p2.org_id = p_org_id AND p2.status = 'completed'
                              AND p2.created_at >= p_from AND p2.created_at <= p_to
                            GROUP BY p2.method
                          ) m
                        ), '{}'::jsonb),
    'invoices_outstanding', COALESCE((
                          SELECT sum(iv.balance_amount)
                          FROM public.invoices iv
                          WHERE iv.org_id = p_org_id AND iv.status <> 'paid'
                        ), 0)
  )
  INTO v_money
  FROM public.payments p
  WHERE p.org_id = p_org_id
    AND p.created_at >= p_from AND p.created_at <= p_to;

  RETURN jsonb_build_object(
    'org_id', p_org_id,
    'from',   p_from,
    'to',     p_to,
    'sales',    v_sales,
    'refunds',  v_refunds,
    'catalog',  v_catalog,
    'stock',    v_stock,
    'people',   v_people,
    'money',    v_money
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_org_metrics(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_org_metrics(uuid, timestamptz, timestamptz) TO authenticated;

COMMENT ON FUNCTION public.admin_org_metrics(uuid, timestamptz, timestamptz) IS
  'Platform-admin view of one organisation''s trading figures. Gated on is_platform_admin(); '
  'takes the org explicitly because the tenant-facing report functions resolve it from '
  'get_tenant_id() and therefore return nothing for an admin.';
