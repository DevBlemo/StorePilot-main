-- ============================================================================
-- STOREPILOT — Soft-delete for organisations
-- ─────────────────────────────────────────────────────────────────────────────
-- Step 4 of the admin-hardening plan. Adds a recoverable hard-delete path
-- for tenant organisations:
--
--   1. organisations.deleted_at      timestamptz — NULL = live row
--   2. Tenant RLS hides soft-deleted orgs from their users immediately.
--      Even if the user's JWT still references the org, they can't read
--      it. Their downstream queries against branches/products/orders
--      keep working because RLS there is keyed on org_id from JWT — but
--      a customer-facing "your org has been removed" banner is the
--      right UX response (handled in app code in a later pass).
--   3. Platform admins still see the row (their additive policy is
--      unchanged), so they can restore it within the 30-day window.
--   4. admin_soft_delete_org / admin_restore_org / admin_purge_deleted_orgs
--      are the only paths that flip these states. Direct UPDATEs are
--      blocked at the RLS layer.
--
-- Hard delete: admin_purge_deleted_orgs() runs hard DELETE on rows where
-- deleted_at is older than the configured grace window (default 30 days).
-- Cascade FK ON DELETE CASCADE on every downstream table means a single
-- DELETE on organisations removes the entire tenant subtree atomically.
-- ============================================================================

-- ─── 1. deleted_at COLUMN + INDEX ──────────────────────────────────────────

ALTER TABLE public.organisations
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

COMMENT ON COLUMN public.organisations.deleted_at IS
  'Soft-delete timestamp. NULL = live. After 30 days, admin_purge_deleted_orgs() permanently removes the row + every cascade dependent.';

-- Partial index — most rows are live; we want fast lookups for the
-- restoration UI and the daily purge sweep.
CREATE INDEX IF NOT EXISTS idx_organisations_deleted
  ON public.organisations(deleted_at) WHERE deleted_at IS NOT NULL;

-- ─── 2. TIGHTEN TENANT RLS ─────────────────────────────────────────────────
-- The existing org_select policy from 00001 lets users read their own
-- org. Replace it so soft-deleted orgs are invisible to tenant users.
-- The 00038 platform_admins additive policy is untouched — admins still
-- see deleted rows for restoration.

DROP POLICY IF EXISTS org_select ON public.organisations;
CREATE POLICY org_select ON public.organisations
  FOR SELECT TO authenticated
  USING (id = public.get_tenant_id() AND deleted_at IS NULL);

-- The org_update policy used to allow tenant admins to edit settings.
-- Same treatment: soft-deleted orgs are immutable from the tenant side.
DROP POLICY IF EXISTS org_update ON public.organisations;
CREATE POLICY org_update ON public.organisations
  FOR UPDATE TO authenticated
  USING (id = public.get_tenant_id() AND deleted_at IS NULL)
  WITH CHECK (id = public.get_tenant_id() AND deleted_at IS NULL);

-- ─── 3. SOFT-DELETE RPC ────────────────────────────────────────────────────
-- The single path for moving an org into the 30-day grace state.
-- Side effects in this order:
--   1. Pause the org's subscription so billing stops accruing.
--   2. Mark every profile in the org is_active=false so existing
--      session refreshes fail (tenant_id JWT keeps working until the
--      session expires — that's by design; the user becomes a no-op
--      identity until their token rolls).
--   3. Set organisations.deleted_at.
--   4. Emit a platform_audit row.

CREATE OR REPLACE FUNCTION public.admin_soft_delete_org(
  p_org_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.organisations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_before public.organisations;
  v_after public.organisations;
  v_subscription public.subscriptions;
BEGIN
  IF NOT public.platform_admin_at_least('admin') THEN
    RAISE EXCEPTION 'admin_soft_delete_org: requires admin tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'admin_soft_delete_org: reason is required (non-empty string)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_before FROM public.organisations WHERE id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_soft_delete_org: org % not found', p_org_id
      USING ERRCODE = 'no_data_found';
  END IF;
  IF v_before.deleted_at IS NOT NULL THEN
    -- Already soft-deleted — idempotent return.
    RETURN v_before;
  END IF;

  -- Pause the subscription (no further plan-cycle charges).
  SELECT * INTO v_subscription FROM public.subscriptions WHERE org_id = p_org_id;
  IF FOUND AND v_subscription.status <> 'paused' THEN
    PERFORM public.transition_subscription_status(
      v_subscription.id, 'paused'::public.subscription_status,
      v_actor, format('Org soft-deleted: %s', p_reason),
      jsonb_build_object('source', 'admin_soft_delete_org')
    );
  END IF;

  -- Deactivate every profile so refreshed sessions can't log back in.
  UPDATE public.profiles
  SET is_active = false
  WHERE org_id = p_org_id AND is_active = true;

  -- Mark the org soft-deleted.
  UPDATE public.organisations
  SET deleted_at = now(),
      is_active = false
  WHERE id = p_org_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'organisation', p_org_id::text, 'delete',
    p_org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason,
    jsonb_build_object('soft_delete', true)
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_soft_delete_org(uuid, text) TO authenticated;

-- ─── 4. RESTORE RPC ────────────────────────────────────────────────────────
-- Bring a soft-deleted org back. Restores deleted_at + is_active on the
-- org row; profiles stay deactivated so the admin can choose which ones
-- to bring back (a future admin UI). Subscription stays paused — the
-- admin should explicitly resume it.

CREATE OR REPLACE FUNCTION public.admin_restore_org(
  p_org_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.organisations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.organisations;
  v_after public.organisations;
BEGIN
  IF NOT public.platform_admin_at_least('admin') THEN
    RAISE EXCEPTION 'admin_restore_org: requires admin tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.organisations WHERE id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_restore_org: org % not found', p_org_id
      USING ERRCODE = 'no_data_found';
  END IF;
  IF v_before.deleted_at IS NULL THEN
    -- Already live — idempotent.
    RETURN v_before;
  END IF;

  UPDATE public.organisations
  SET deleted_at = NULL,
      is_active = true
  WHERE id = p_org_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'organisation', p_org_id::text, 'restore',
    p_org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_restore_org(uuid, text) TO authenticated;

-- ─── 5. PURGE RPC (HARD DELETE PAST GRACE WINDOW) ──────────────────────────
-- Runs through every org with `deleted_at < now() - grace` and hard-
-- deletes. ON DELETE CASCADE everywhere takes the entire tenant subtree
-- with it.
--
-- Superadmin-only because this is irreversible. Intended to be called:
--   - From a daily Supabase scheduled job, OR
--   - From a manual admin button in the platform UI.
--
-- Returns the number of orgs purged. Each purge emits one final audit
-- row with the snapshot, so even after the row is gone we can answer
-- "what was the org named X that got deleted on date Y?".

CREATE OR REPLACE FUNCTION public.admin_purge_deleted_orgs(
  p_grace_days integer DEFAULT 30,
  p_limit integer DEFAULT 100
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org RECORD;
  v_purged int := 0;
BEGIN
  IF NOT public.platform_admin_at_least('superadmin') THEN
    RAISE EXCEPTION 'admin_purge_deleted_orgs: requires superadmin tier'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_grace_days < 1 THEN
    RAISE EXCEPTION 'admin_purge_deleted_orgs: grace_days must be ≥ 1 (got %)', p_grace_days
      USING ERRCODE = 'check_violation';
  END IF;

  FOR v_org IN
    SELECT id, name, slug, deleted_at, plan, created_at
    FROM public.organisations
    WHERE deleted_at IS NOT NULL
      AND deleted_at < now() - make_interval(days => p_grace_days)
    ORDER BY deleted_at ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM public.record_platform_audit(
      'organisation', v_org.id::text, 'purge',
      NULL, NULL,
      to_jsonb(v_org), NULL,
      format('Hard-deleted after %s-day grace window', p_grace_days),
      jsonb_build_object(
        'org_snapshot', to_jsonb(v_org),
        'grace_days', p_grace_days
      )
    );

    DELETE FROM public.organisations WHERE id = v_org.id;
    v_purged := v_purged + 1;
  END LOOP;

  RETURN v_purged;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_purge_deleted_orgs(integer, integer) TO authenticated;

COMMENT ON FUNCTION public.admin_purge_deleted_orgs(integer, integer) IS
  'Hard-deletes orgs past the soft-delete grace window. Superadmin-only. Idempotent batch — run periodically or manually. Returns count purged.';
