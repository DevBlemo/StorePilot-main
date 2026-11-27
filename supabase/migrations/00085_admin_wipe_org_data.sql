-- ============================================================================
-- STOREPILOT — Clear a tenant's data without deleting the tenant
-- ─────────────────────────────────────────────────────────────────────────────
-- Onboarding a real shop usually means trading on the account for a while
-- first — test sales, trial products, imported history that turned out wrong.
-- Then the shop goes live and all of that has to go, while the account, its
-- branches, its staff logins and its subscription stay exactly as they are.
--
-- Deleting the organisation row would do it, but it cascades the organisation
-- too. Deleting table by table from the app is worse: PostgREST has no
-- transaction, so a failure halfway through leaves a tenant with orders whose
-- products are gone and no way back. This is one function, one transaction —
-- it either all goes or none of it does.
--
-- WHAT IS NEVER TOUCHED
--   organisations, branches, profiles (staff logins), custom_roles,
--   profile_branches, subscriptions, branch_subscriptions, billing_events,
--   payment_attempts, capability_overrides, support_sessions, platform_audit.
--   The account survives; only what it recorded goes.
--
-- THE TRAP THIS ENCODES
--   products cascades into twelve tables — order_items, stock_adjustments,
--   inventory, stock_take_items, transfer_order_items, purchase_order_items
--   and more. So clearing the catalogue while keeping sales does NOT keep
--   sales: the orders survive with every line silently removed, which reads
--   as a shop that sold nothing for nothing. Rather than let a caller ask for
--   that, `catalogue` expands to include `sales` and `stock`, and the
--   expansion is reported back so the screen can show it before anyone
--   confirms.
--
-- ORDERING
--   Must run after 00083_stock_alerts: the `stock` group names the four
--   stock-alert tables that migration creates, and org_data_group_tables
--   would otherwise reference tables that do not exist yet.
--
-- GUARDS
--   Platform-admin tier + an active support session for that org (the same
--   gate as admin_void_order), plus the org's exact name typed back. Every run
--   writes a platform_audit row with the counts it removed BEFORE it removes
--   them, so the record survives the deletion it describes.
-- ============================================================================

/* ── Group definitions ───────────────────────────────────────────────────
   Kept in one function so the preview and the wipe can never disagree about
   what a group means. Adding a table to a group updates both at once.        */

CREATE OR REPLACE FUNCTION public.org_data_group_tables(p_group text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_group
    -- Deleting orders cascades order_items and payments; cash_movements,
    -- invoices and loyalty_ledger keep their rows with the link set null.
    WHEN 'sales' THEN ARRAY['orders', 'order_items', 'payments']

    -- products cascades widely. quota_usage rides along because it counts
    -- lifetime products against the plan — leaving it would have a shop that
    -- deleted its catalogue still at its product ceiling.
    WHEN 'catalogue' THEN ARRAY[
      'products', 'product_units', 'product_variants', 'categories',
      'promotions', 'quota_usage'
    ]

    WHEN 'stock' THEN ARRAY[
      'inventory', 'inventory_batches', 'stock_adjustments',
      'stock_takes', 'stock_take_items',
      'transfer_orders', 'transfer_order_items',
      'purchase_orders', 'purchase_order_items',
      'production_recipes', 'production_recipe_items', 'production_batches',
      'stock_alert_events', 'stock_alert_states',
      'stock_notifications', 'stock_notification_recipients'
    ]

    WHEN 'customers' THEN ARRAY['customers', 'loyalty_ledger']
    WHEN 'suppliers' THEN ARRAY['suppliers']

    WHEN 'finance' THEN ARRAY[
      'invoices', 'invoice_items', 'invoice_payments',
      'expenses', 'recurring_expenses', 'expense_budgets', 'expense_categories'
    ]

    -- What staff did at the till, as opposed to who they are. The logins
    -- themselves are in profiles and are never touched.
    WHEN 'staff_activity' THEN ARRAY[
      'shifts', 'cash_movements', 'time_clock_entries'
    ]

    WHEN 'history' THEN ARRAY[
      'audit_logs', 'ai_conversations', 'ai_messages',
      'ai_usage_log', 'ai_response_cache'
    ]
    ELSE ARRAY[]::text[]
  END;
$$;

COMMENT ON FUNCTION public.org_data_group_tables(text) IS
  'Tables belonging to one wipe group. Single source of truth shared by the preview and the wipe.';

/**
 * Expand a selection to include the groups it cannot be performed without.
 *
 * Only one implication exists and it is the important one: clearing the
 * catalogue cascades order lines and stock rows, so asking for `catalogue`
 * alone would quietly hollow out sales and stock rather than leaving them
 * intact. Expanding is honest about that; refusing would just move the
 * problem to the caller.
 */
CREATE OR REPLACE FUNCTION public.expand_org_data_groups(p_groups text[])
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN 'catalogue' = ANY(p_groups)
      THEN ARRAY(SELECT DISTINCT unnest(p_groups || ARRAY['sales', 'stock']))
    ELSE ARRAY(SELECT DISTINCT unnest(p_groups))
  END;
$$;

COMMENT ON FUNCTION public.expand_org_data_groups(text[]) IS
  'Adds groups a selection implies. catalogue pulls in sales and stock, because products cascade into order_items and inventory.';

/**
 * Rows one table holds for one org.
 *
 * Most tables answer directly through org_id. The five that don't are line
 * tables reached through their parent — they are the ones a hand-written
 * cleanup misses, which is exactly why they are named explicitly here rather
 * than left to a generic query.
 */
CREATE OR REPLACE FUNCTION public.count_org_rows(p_org_id uuid, p_table text)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count bigint;
  v_sql   text;
BEGIN
  v_sql := CASE p_table
    WHEN 'invoice_items' THEN
      'SELECT count(*) FROM public.invoice_items x JOIN public.invoices p ON p.id = x.invoice_id WHERE p.org_id = $1'
    WHEN 'purchase_order_items' THEN
      'SELECT count(*) FROM public.purchase_order_items x JOIN public.purchase_orders p ON p.id = x.po_id WHERE p.org_id = $1'
    WHEN 'stock_take_items' THEN
      'SELECT count(*) FROM public.stock_take_items x JOIN public.stock_takes p ON p.id = x.stock_take_id WHERE p.org_id = $1'
    WHEN 'transfer_order_items' THEN
      'SELECT count(*) FROM public.transfer_order_items x JOIN public.transfer_orders p ON p.id = x.transfer_id WHERE p.org_id = $1'
    WHEN 'production_recipe_items' THEN
      'SELECT count(*) FROM public.production_recipe_items x JOIN public.production_recipes p ON p.id = x.recipe_id WHERE p.org_id = $1'
    ELSE
      -- Identifier comes from org_data_group_tables, never from a caller, but
      -- quoted anyway so this can never become an injection point if that
      -- ever changes.
      format('SELECT count(*) FROM public.%I WHERE org_id = $1', p_table)
  END;

  EXECUTE v_sql INTO v_count USING p_org_id;
  RETURN COALESCE(v_count, 0);
END;
$$;

COMMENT ON FUNCTION public.count_org_rows(uuid, text) IS
  'Rows one table holds for one org, reaching line tables through their parent. Internal helper for the preview and wipe.';

/* ── Preview ─────────────────────────────────────────────────────────────
   What a run would remove, without removing it. Counted the same way the
   wipe counts, so the screen and the outcome agree.                          */

CREATE OR REPLACE FUNCTION public.admin_org_data_preview(
  p_org_id uuid,
  p_groups text[]
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_expanded text[];
  v_tables   text[];
  v_table    text;
  v_count    bigint;
  v_counts   jsonb := '{}'::jsonb;
  v_total    bigint := 0;
  v_org      public.organisations;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_org_data_preview: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_org FROM public.organisations WHERE id = p_org_id;
  IF v_org.id IS NULL THEN
    RAISE EXCEPTION 'admin_org_data_preview: organisation % not found', p_org_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(p_org_id) THEN
    RAISE EXCEPTION 'admin_org_data_preview: requires an active support session for org %', p_org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_expanded := public.expand_org_data_groups(p_groups);

  SELECT COALESCE(array_agg(DISTINCT t), ARRAY[]::text[]) INTO v_tables
  FROM unnest(v_expanded) g, unnest(public.org_data_group_tables(g)) t;

  FOREACH v_table IN ARRAY v_tables LOOP
    -- Child tables carry no org_id of their own; they are reached through the
    -- parent that does. Counted here so the preview matches what the cascade
    -- will actually take.
    v_count := public.count_org_rows(p_org_id, v_table);
    IF v_count > 0 THEN
      v_counts := v_counts || jsonb_build_object(v_table, v_count);
      v_total := v_total + v_count;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'org_id', p_org_id,
    'org_name', v_org.name,
    'requested_groups', to_jsonb(p_groups),
    'effective_groups', to_jsonb(v_expanded),
    'added_groups', to_jsonb(
      ARRAY(SELECT unnest(v_expanded) EXCEPT SELECT unnest(p_groups))
    ),
    'counts', v_counts,
    'total_rows', v_total
  );
END;
$$;

COMMENT ON FUNCTION public.admin_org_data_preview(uuid, text[]) IS
  'Row counts a wipe would remove, per table. Same counting as admin_wipe_org_data so the screen cannot promise something different from what happens.';

GRANT EXECUTE ON FUNCTION public.admin_org_data_preview(uuid, text[]) TO authenticated;

/* ── The wipe ────────────────────────────────────────────────────────────  */

CREATE OR REPLACE FUNCTION public.admin_wipe_org_data(
  p_org_id       uuid,
  p_groups       text[],
  /** The org's exact name, typed back. Guards against wiping the wrong row. */
  p_confirm_name text,
  p_reason       text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org      public.organisations;
  v_expanded text[];
  v_preview  jsonb;
BEGIN
  -- Destroying a tenant's records is an admin-tier action, not support-tier.
  -- Reading their data to help them is one thing; erasing it is another.
  IF NOT public.platform_admin_at_least('admin') THEN
    RAISE EXCEPTION 'admin_wipe_org_data: requires admin tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'admin_wipe_org_data: a reason of at least 10 characters is required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_org FROM public.organisations WHERE id = p_org_id FOR UPDATE;
  IF v_org.id IS NULL THEN
    RAISE EXCEPTION 'admin_wipe_org_data: organisation % not found', p_org_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(p_org_id) THEN
    RAISE EXCEPTION 'admin_wipe_org_data: requires an active support session for org %', p_org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Typed confirmation. Case- and space-insensitive, because the point is to
  -- prove the operator knows which tenant they are on, not to test typing.
  IF lower(trim(COALESCE(p_confirm_name, ''))) <> lower(trim(v_org.name)) THEN
    RAISE EXCEPTION 'admin_wipe_org_data: confirmation name does not match "%"', v_org.name
      USING ERRCODE = 'check_violation';
  END IF;

  v_expanded := public.expand_org_data_groups(p_groups);
  IF array_length(v_expanded, 1) IS NULL THEN
    RAISE EXCEPTION 'admin_wipe_org_data: no data groups selected'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Counted and recorded BEFORE anything goes, so the audit row survives the
  -- deletion it describes. A count taken afterwards would all be zero.
  v_preview := public.admin_org_data_preview(p_org_id, p_groups);

  PERFORM public.record_platform_audit(
    'organisation', p_org_id::text, 'wipe_data',
    p_org_id, NULL,
    v_preview, NULL, p_reason,
    jsonb_build_object(
      'requested_groups', to_jsonb(p_groups),
      'effective_groups', to_jsonb(v_expanded)
    )
  );

  /* Deletion order.
     Parents last, and the NO ACTION references to branches mean nothing here
     because branches are never deleted. Within a group the cascades do most
     of the work; the explicit statements below exist so the order is legible
     rather than depending on which FK happens to fire first. */

  IF 'history' = ANY(v_expanded) THEN
    DELETE FROM public.ai_messages      WHERE org_id = p_org_id;
    DELETE FROM public.ai_conversations WHERE org_id = p_org_id;
    DELETE FROM public.ai_usage_log     WHERE org_id = p_org_id;
    DELETE FROM public.ai_response_cache WHERE org_id = p_org_id;
    DELETE FROM public.audit_logs       WHERE org_id = p_org_id;
  END IF;

  IF 'finance' = ANY(v_expanded) THEN
    -- invoice_items and invoice_payments cascade from invoices.
    DELETE FROM public.invoices           WHERE org_id = p_org_id;
    DELETE FROM public.expenses           WHERE org_id = p_org_id;
    DELETE FROM public.recurring_expenses WHERE org_id = p_org_id;
    DELETE FROM public.expense_budgets    WHERE org_id = p_org_id;
    DELETE FROM public.expense_categories WHERE org_id = p_org_id;
  END IF;

  IF 'staff_activity' = ANY(v_expanded) THEN
    DELETE FROM public.cash_movements     WHERE org_id = p_org_id;
    DELETE FROM public.shifts             WHERE org_id = p_org_id;
    DELETE FROM public.time_clock_entries WHERE org_id = p_org_id;
  END IF;

  IF 'sales' = ANY(v_expanded) THEN
    -- order_items and payments cascade from orders.
    DELETE FROM public.orders WHERE org_id = p_org_id;
  END IF;

  IF 'customers' = ANY(v_expanded) THEN
    -- loyalty_ledger cascades; orders/invoices keep their rows with the
    -- customer link set null, which is what a walk-in sale looks like.
    DELETE FROM public.customers WHERE org_id = p_org_id;
  END IF;

  IF 'stock' = ANY(v_expanded) THEN
    DELETE FROM public.stock_alert_events           WHERE org_id = p_org_id;
    DELETE FROM public.stock_alert_states           WHERE org_id = p_org_id;
    DELETE FROM public.stock_notifications          WHERE org_id = p_org_id;
    DELETE FROM public.stock_notification_recipients WHERE org_id = p_org_id;
    DELETE FROM public.production_batches           WHERE org_id = p_org_id;
    DELETE FROM public.production_recipes           WHERE org_id = p_org_id;
    DELETE FROM public.transfer_orders              WHERE org_id = p_org_id;
    DELETE FROM public.purchase_orders              WHERE org_id = p_org_id;
    DELETE FROM public.stock_takes                  WHERE org_id = p_org_id;
    DELETE FROM public.stock_adjustments            WHERE org_id = p_org_id;
    DELETE FROM public.inventory_batches            WHERE org_id = p_org_id;
    DELETE FROM public.inventory                    WHERE org_id = p_org_id;
  END IF;

  IF 'suppliers' = ANY(v_expanded) THEN
    DELETE FROM public.suppliers WHERE org_id = p_org_id;
  END IF;

  IF 'catalogue' = ANY(v_expanded) THEN
    DELETE FROM public.promotions       WHERE org_id = p_org_id;
    DELETE FROM public.product_units    WHERE org_id = p_org_id;
    DELETE FROM public.product_variants WHERE org_id = p_org_id;
    DELETE FROM public.products         WHERE org_id = p_org_id;
    DELETE FROM public.categories       WHERE org_id = p_org_id;
    -- Lifetime plan counters. Left alone, a shop that cleared its catalogue
    -- would still be sitting at its product ceiling.
    DELETE FROM public.quota_usage      WHERE org_id = p_org_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'org_id', p_org_id,
    'org_name', v_org.name,
    'effective_groups', to_jsonb(v_expanded),
    'removed', v_preview -> 'counts',
    'total_rows', v_preview -> 'total_rows'
  );
END;
$$;

COMMENT ON FUNCTION public.admin_wipe_org_data(uuid, text[], text, text) IS
  'Clear selected data groups for one organisation in a single transaction, keeping the org, its branches, staff logins, roles and subscription. Admin tier + active support session + the org name typed back. Audited before it runs.';

GRANT EXECUTE ON FUNCTION public.admin_wipe_org_data(uuid, text[], text, text) TO authenticated;
