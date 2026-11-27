-- ============================================================================
-- STOREPILOT — Bulletproof the audit trigger against org cascade deletes
-- ─────────────────────────────────────────────────────────────────────────────
-- 00061 added a short-circuit in tg_audit_log() for `TG_OP = 'DELETE' AND
-- TG_TABLE_NAME = 'organisations'`. That handles the AFTER trigger on the
-- org row itself.
--
-- But there's a second failure path: when we DELETE FROM organisations,
-- PostgreSQL cascade-deletes dependent rows (profiles, orders, etc.). Each
-- of those deletions fires its OWN audit trigger. Depending on cascade
-- ordering, those triggers may fire when the org row is already gone — at
-- which point the INSERT into audit_logs (org_id = X) fails the FK to
-- organisations.id = X.
--
-- This migration closes that hole two ways:
--
--   1. Drop the AFTER DELETE trigger on organisations entirely (the
--      INSERT/UPDATE audit still runs). Recording "this org was deleted"
--      in its own audit_logs is moot anyway — those rows cascade-disappear
--      with the org. Tenant-deletion accountability lives in the
--      application server log (see [adminHardDeleteOrgAction]) and could
--      move to a platform_audit_logs table later if needed.
--
--   2. Add a defensive `EXISTS (org)` check in the function body before
--      every insert. If the org row is gone when a dependent's audit
--      trigger fires (cascade ordering edge case), we skip silently rather
--      than blowing up the whole cascade with a FK violation.
--
-- Both changes are idempotent and safe to re-run.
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
  -- Belt: skip the audit on direct DELETE of organisations. (Trigger
  -- doesn't fire here after step 1 below, but the check stays for
  -- defence in depth if the trigger is ever re-attached.)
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

  -- Braces: during a cascade DELETE on an org, dependent rows fire
  -- their AFTER triggers. PostgreSQL's exact ordering of the parent's
  -- physical deletion vs each cascaded child's trigger is not something
  -- we want to depend on — so verify the org actually still exists
  -- before inserting an audit row that references it. If it's gone,
  -- skip silently (the audit row would just cascade-delete anyway).
  IF NOT EXISTS (SELECT 1 FROM public.organisations WHERE id = v_org_id) THEN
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
  'Generic AFTER INSERT/UPDATE/DELETE audit trigger. Skips DELETE on organisations entirely, and verifies the org still exists before any insert so cascading deletes never trigger FK violations on audit_logs.org_id.';

-- ─── Re-attach trigger on organisations WITHOUT the DELETE branch ───────────
--
-- The trigger now only fires on INSERT and UPDATE. Deletions are not
-- audited via this table; they go to the application server log.

DROP TRIGGER IF EXISTS audit_log_trigger ON public.organisations;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE ON public.organisations
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();
