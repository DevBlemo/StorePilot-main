-- 00097: Bring back expense categories cleared by a data wipe.
--
-- admin_wipe_org_data's 'finance' group deletes every expense category, but the
-- default 19 are only seeded when an organisation is created. A wiped shop was
-- left with an empty Category dropdown on Record an Expense, and on the budget
-- and recurring expense forms, with nothing it could do from its own screens
-- but retype them. Plush Beddings has been in that state since its wipe on
-- 31 Oct 2026, and one TEST BLEMO account since 1 Nov 2026.
--
--   1. Re-seed every organisation that has no expense categories. Organisations
--      that have any are left alone, and the seed skips names already present.
--   2. Re-seed inside the wipe, so this can't happen again. Custom categories
--      still go with the wipe; only the defaults return.
--
-- The function body is 00093's with the one PERFORM added. The 'history' branch
-- still names the AI tables dropped in 00095: the app no longer requests that
-- group (see the note in 00095), so it is left as it was.

BEGIN;

DO $backfill$
DECLARE v_org uuid;
BEGIN
  FOR v_org IN
    SELECT o.id
    FROM public.organisations o
    WHERE NOT EXISTS (
      SELECT 1 FROM public.expense_categories c WHERE c.org_id = o.id
    )
  LOOP
    PERFORM public.seed_default_expense_categories(v_org);
  END LOOP;
END
$backfill$;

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
    -- audit_logs is not deleted: see 00093. The wipe itself is logged there.
  END IF;

  IF 'finance' = ANY(v_expanded) THEN
    -- invoice_items and invoice_payments cascade from invoices.
    DELETE FROM public.invoices           WHERE org_id = p_org_id;
    DELETE FROM public.expenses           WHERE org_id = p_org_id;
    DELETE FROM public.recurring_expenses WHERE org_id = p_org_id;
    DELETE FROM public.expense_budgets    WHERE org_id = p_org_id;
    DELETE FROM public.expense_categories WHERE org_id = p_org_id;
    -- The defaults are part of the account, not its records. Without them the
    -- shop has an empty category list and can't record an expense, and owners
    -- have no way to bring system categories back themselves.
    PERFORM public.seed_default_expense_categories(p_org_id);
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

COMMIT;
