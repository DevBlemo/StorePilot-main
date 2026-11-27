-- ============================================================================
-- STOREPILOT — Skip audit trigger when an organisation is being deleted
-- ─────────────────────────────────────────────────────────────────────────────
-- The audit trigger from 00018 writes an audit_logs row for every mutation
-- on tenant-owned tables. That works fine for INSERT/UPDATE on any table
-- AND for DELETE on every table EXCEPT organisations.
--
-- The org case hits a FK violation:
--   1. DELETE FROM organisations WHERE id = X
--   2. AFTER DELETE trigger fires on organisations
--   3. Trigger tries to INSERT into audit_logs (org_id = X, ...)
--   4. audit_logs.org_id FK references organisations(id)
--   5. Org X is gone at AFTER-DELETE time → FK violation → whole txn rolls back
--
-- Recording the org's own deletion in its own audit_logs is also pointless
-- — audit_logs.org_id is ON DELETE CASCADE, so any audit row we managed to
-- insert would be cascade-removed in the same transaction. The audit trail
-- for that tenant disappears the moment the tenant does, by design.
--
-- Fix: short-circuit the trigger when TG_OP = 'DELETE' AND TG_TABLE_NAME =
-- 'organisations'. Every other table-op combination keeps its existing
-- behaviour. Hard-delete hard-delete actions on tenants work again.
--
-- Note: this does NOT affect inserts/updates on organisations (those still
-- get logged), and it does NOT affect deletes on any other table (those
-- write audit rows because their org_id still exists during the cascade).
-- ============================================================================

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
  -- Skip the audit when an organisation row is being deleted — see header
  -- comment for the reasoning. Every other (table, op) combination falls
  -- through to the normal path.
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'organisations' THEN
    RETURN OLD;
  END IF;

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

  IF TG_TABLE_NAME = 'organisations' THEN
    v_org_id := v_entity_id;
  ELSIF TG_TABLE_NAME = 'purchase_order_items' THEN
    SELECT po.org_id INTO v_org_id
    FROM public.purchase_orders po
    WHERE po.id = nullif(v_row->>'po_id', '')::uuid;
  ELSE
    v_org_id := nullif(v_row->>'org_id', '')::uuid;
  END IF;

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
  'Generic AFTER INSERT/UPDATE/DELETE audit trigger. Skips DELETE on organisations (FK on audit_logs.org_id would always fail since the org is gone by AFTER-DELETE time, and the audit row would cascade-delete anyway).';
