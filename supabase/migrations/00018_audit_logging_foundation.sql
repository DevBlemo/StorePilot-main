-- ============================================================================
-- STOREPILOT — Audit logging foundation (Phase A)
-- ─────────────────────────────────────────────────────────────────────────────
-- Triggers every mutating action on tenant-owned tables to write a row to
-- public.audit_logs. Captures user_id (from JWT), normalised action verb
-- (create/update/delete), entity type, entity id, and full before/after
-- snapshots as JSONB.
--
-- Why a generic plpgsql trigger?
--   * One function applied to every audited table — no per-table handler to
--     keep in sync as schemas evolve.
--   * SECURITY DEFINER + owner = postgres bypasses RLS on audit_logs writes
--     so the trigger never gets blocked by tenant policies.
--   * org_id is resolved from the affected row (almost every table has it
--     directly; purchase_order_items and organisations need fallbacks).
--
-- Lockdown:
--   * REVOKE INSERT/UPDATE/DELETE on audit_logs from authenticated/anon —
--     the only legal writer is the trigger, running as postgres.
--   * SELECT policy tightened to org admins only. Cashiers/Accountants
--     don't get to inspect the audit trail.
--
-- Subsequent migrations (B–D for branch scoping, etc.) will fire these
-- triggers as they backfill data — every row movement becomes a permanent
-- audit entry attributed to "System" (auth.uid() is null in migration
-- contexts, which the UI surfaces as the System actor).
-- ============================================================================

-- ─── 1. Generic audit trigger function ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.tg_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_user_id   uuid;
  v_org_id    uuid;
  v_entity_id uuid;
  v_action    text;
  v_old       jsonb;
  v_new       jsonb;
  v_row       jsonb;
BEGIN
  v_user_id := auth.uid();

  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
    v_old := v_row;
    v_action := 'delete';
  ELSIF TG_OP = 'INSERT' THEN
    v_row := to_jsonb(NEW);
    v_new := v_row;
    v_action := 'create';
  ELSE  -- UPDATE
    v_row := to_jsonb(NEW);
    v_old := to_jsonb(OLD);
    v_new := v_row;
    v_action := 'update';
  END IF;

  v_entity_id := nullif(v_row->>'id', '')::uuid;

  -- Resolve org_id. Almost every table has it as a column on the row;
  -- organisations IS the org, and purchase_order_items goes via the parent.
  IF TG_TABLE_NAME = 'organisations' THEN
    v_org_id := v_entity_id;
  ELSIF TG_TABLE_NAME = 'purchase_order_items' THEN
    SELECT po.org_id INTO v_org_id
    FROM public.purchase_orders po
    WHERE po.id = nullif(v_row->>'po_id', '')::uuid;
  ELSE
    v_org_id := nullif(v_row->>'org_id', '')::uuid;
  END IF;

  -- Defensive: if we can't pin down which tenant this belongs to, swallow
  -- the audit silently rather than fail the underlying operation.
  IF v_org_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  INSERT INTO public.audit_logs (
    org_id, user_id, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    v_org_id,
    v_user_id,
    v_action,
    TG_TABLE_NAME,
    v_entity_id,
    v_old,
    v_new
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

COMMENT ON FUNCTION public.tg_audit_log() IS
  'Generic AFTER INSERT/UPDATE/DELETE audit trigger. Writes a row to public.audit_logs with full before/after snapshots. SECURITY DEFINER + postgres ownership bypasses RLS on the write side.';

-- ─── 2. Attach trigger to every tenant-owned table ──────────────────────────

DO $$
DECLARE
  t       text;
  tables  text[] := ARRAY[
    'organisations',
    'branches',
    'profiles',
    'profile_branches',
    'custom_roles',
    'categories',
    'products',
    'product_variants',
    'inventory',
    'inventory_batches',
    'stock_adjustments',
    'customers',
    'orders',
    'order_items',
    'payments',
    'suppliers',
    'purchase_orders',
    'purchase_order_items',
    'promotions',
    'shifts'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS audit_log_trigger ON public.%I;', t
    );
    EXECUTE format(
      'CREATE TRIGGER audit_log_trigger
         AFTER INSERT OR UPDATE OR DELETE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();',
      t
    );
  END LOOP;
END $$;

-- ─── 3. Lock down audit_logs writes + tighten reads ─────────────────────────

-- Strip direct write capability from end-user roles. The trigger function
-- writes via its SECURITY DEFINER context (postgres), so this doesn't break
-- the audit trail — it just prevents forged entries.
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM anon;

-- Existing INSERT policy is moot now that the role grant is gone — drop it
-- so policy listings don't suggest end-users could ever insert.
DROP POLICY IF EXISTS audit_insert ON public.audit_logs;

-- Read access tightened: only org admins can inspect the audit trail.
DROP POLICY IF EXISTS audit_select ON public.audit_logs;
CREATE POLICY audit_admin_select ON public.audit_logs
  FOR SELECT
  USING (
    org_id = public.get_tenant_id()
    AND public.is_org_admin()
  );
