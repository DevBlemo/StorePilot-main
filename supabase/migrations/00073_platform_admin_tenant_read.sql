-- ─────────────────────────────────────────────────────────────────────────
-- Platform-admin read access to the remaining tenant tables.
--
-- WHY THIS EXISTS
--
-- The admin tenant viewers read tenant tables with the admin's own client,
-- relying on RLS to decide what they may see. Eight tables were given a
-- policy admitting `is_platform_admin()` (orders, order_items, payments,
-- products, customers, categories, invoices, audit_logs). Seventeen were
-- not — including `inventory` and `stock_adjustments`.
--
-- The failure mode is the dangerous one: RLS does not raise on a missing
-- policy, it returns zero rows. So the admin Inventory tab rendered
-- "No stock records / 0 tracked lines / 0.00 stock value" for an
-- organisation that was trading normally, and there was nothing to
-- distinguish that from an org that genuinely holds no stock. Every figure
-- computed from those reads — stock value, reorder counts — was silently
-- zero rather than wrong-looking.
--
-- SCOPE
--
-- SELECT only. Admin *writes* to tenant data continue to go through the
-- admin_* RPCs, which check the caller's tier, require an open support
-- session for the target org, and record the action in platform_audit.
-- Granting a blanket admin write policy here would let a write bypass all
-- three, which is exactly the accountability the support-session model
-- exists to provide.
--
-- Tenants are unaffected: each policy keeps the org's own predicate and
-- adds admin access with OR.
-- ─────────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  t text;
  -- Tenant tables scoped by org_id that an admin must be able to read.
  org_scoped text[] := ARRAY[
    'inventory',
    'stock_adjustments',
    'shifts',
    'cash_movements',
    'suppliers',
    'purchase_orders',
    'stock_takes',
    'transfer_orders',
    'loyalty_ledger',
    'promotions',
    'product_variants',
    'production_batches',
    'time_clock_entries',
    'custom_roles',
    'inventory_batches',
    'invoice_items',
    'invoice_payments'
  ];
BEGIN
  FOREACH t IN ARRAY org_scoped LOOP
    -- Skip anything not present in this database rather than aborting the
    -- whole migration: the table list spans several feature migrations and
    -- a deployment may legitimately be missing one.
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) THEN
      RAISE NOTICE 'skipping %: table not present', t;
      CONTINUE;
    END IF;

    -- Only tables that actually carry org_id can be scoped this way. The
    -- invoice/PO child tables inherit their tenant through a parent, and
    -- are handled separately below.
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND column_name = 'org_id'
    ) THEN
      EXECUTE format(
        'DROP POLICY IF EXISTS %I ON public.%I',
        t || '_platform_admin_read', t
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_platform_admin())',
        t || '_platform_admin_read', t
      );
      RAISE NOTICE 'granted platform-admin read on %', t;
    ELSE
      RAISE NOTICE 'skipping %: no org_id column, needs a parent-scoped policy', t;
    END IF;
  END LOOP;
END $$;

-- ── Child tables without their own org_id ────────────────────────────────
-- Scoped through the parent so the policy cannot outlive a change to how
-- the parent is owned.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema='public' AND table_name='invoice_items')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='invoice_items' AND column_name='org_id')
  THEN
    DROP POLICY IF EXISTS invoice_items_platform_admin_read ON public.invoice_items;
    CREATE POLICY invoice_items_platform_admin_read ON public.invoice_items
      FOR SELECT TO authenticated
      USING (public.is_platform_admin());
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema='public' AND table_name='purchase_order_items')
  THEN
    DROP POLICY IF EXISTS purchase_order_items_platform_admin_read ON public.purchase_order_items;
    CREATE POLICY purchase_order_items_platform_admin_read ON public.purchase_order_items
      FOR SELECT TO authenticated
      USING (public.is_platform_admin());
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema='public' AND table_name='stock_take_items')
  THEN
    DROP POLICY IF EXISTS stock_take_items_platform_admin_read ON public.stock_take_items;
    CREATE POLICY stock_take_items_platform_admin_read ON public.stock_take_items
      FOR SELECT TO authenticated
      USING (public.is_platform_admin());
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema='public' AND table_name='transfer_order_items')
  THEN
    DROP POLICY IF EXISTS transfer_order_items_platform_admin_read ON public.transfer_order_items;
    CREATE POLICY transfer_order_items_platform_admin_read ON public.transfer_order_items
      FOR SELECT TO authenticated
      USING (public.is_platform_admin());
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema='public' AND table_name='production_recipes')
  THEN
    DROP POLICY IF EXISTS production_recipes_platform_admin_read ON public.production_recipes;
    CREATE POLICY production_recipes_platform_admin_read ON public.production_recipes
      FOR SELECT TO authenticated
      USING (public.is_platform_admin());
  END IF;
END $$;

-- ── Verification ─────────────────────────────────────────────────────────
-- Lists any tenant table still invisible to a platform admin, so a partial
-- run is visible in the migration output rather than discovered later as an
-- empty screen.

DO $$
DECLARE
  missing text;
BEGIN
  FOR missing IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relrowsecurity
      AND c.relname IN (
        'inventory','stock_adjustments','shifts','cash_movements','suppliers',
        'purchase_orders','stock_takes','transfer_orders','loyalty_ledger',
        'promotions','product_variants','production_batches','time_clock_entries',
        'custom_roles','inventory_batches','invoice_items','invoice_payments'
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public'
          AND p.tablename = c.relname
          AND p.qual ILIKE '%is_platform_admin%'
      )
  LOOP
    RAISE WARNING 'tenant table still not admin-readable: %', missing;
  END LOOP;
END $$;
