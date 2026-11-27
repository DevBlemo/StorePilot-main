-- ============================================================================
-- STOREPILOT — Admin-initiated branch CRUD
-- ─────────────────────────────────────────────────────────────────────────────
-- Fifth entity in the "platform admin can edit tenant data" series.
-- Branches already carry `is_active` (00001) — that's the deactivation
-- flag. No schema additions required.
--
-- Hard delete is intentionally NOT exposed. Most FKs pointing at
-- branches use ON DELETE RESTRICT (orders, shifts, invoices, stock
-- takes, transfers, time clock, cash movements). A branch with any
-- operational history cannot be deleted at the DB level even if we
-- tried. Deactivation is the safe, recoverable path.
--
-- Last-active-branch protection: the org needs at least one active
-- branch to be operable (POS, inventory, shifts all key on branch).
-- admin_deactivate_branch refuses to flip the last active row, mirroring
-- the tenant-side setBranchActiveAction rule.
--
-- Branch billing (branch_subscriptions) + branch-scoped capability
-- overrides remain on their existing RPCs (admin_set_branch_plan,
-- admin_grant_override). The admin UI links to those flows instead of
-- duplicating them.
-- ============================================================================

-- ─── 1. admin_create_branch ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_create_branch(
  p_org_id uuid,
  p_input jsonb,
  p_reason text DEFAULT NULL
) RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_after public.branches;
  v_name text;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_create_branch: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT public.has_active_support_session(p_org_id) THEN
    RAISE EXCEPTION 'admin_create_branch: requires an active support session for org %', p_org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.organisations
    WHERE id = p_org_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'admin_create_branch: org % not found or archived', p_org_id
      USING ERRCODE = 'no_data_found';
  END IF;

  v_name := nullif(trim(coalesce(p_input->>'name', '')), '');
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'admin_create_branch: name is required'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.branches (
    org_id, name, address, phone, email, settings, is_active
  ) VALUES (
    p_org_id,
    v_name,
    nullif(trim(coalesce(p_input->>'address', '')), ''),
    nullif(trim(coalesce(p_input->>'phone', '')), ''),
    nullif(trim(coalesce(p_input->>'email', '')), ''),
    coalesce(p_input->'settings', '{}'::jsonb),
    true
  )
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'branch', v_after.id::text, 'create',
    p_org_id, v_after.id,
    NULL, to_jsonb(v_after), p_reason,
    jsonb_build_object('quota_bypass', true)
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_create_branch(uuid, jsonb, text) TO authenticated;

-- ─── 2. admin_update_branch ────────────────────────────────────────────────
-- Partial update of name / address / phone / email / settings. The
-- is_active flag has its own dedicated RPCs (deactivate/reactivate) so
-- this RPC never accidentally takes a branch offline.

CREATE OR REPLACE FUNCTION public.admin_update_branch(
  p_branch_id uuid,
  p_input jsonb,
  p_reason text DEFAULT NULL
) RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.branches;
  v_after public.branches;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_update_branch: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.branches WHERE id = p_branch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_update_branch: branch % not found', p_branch_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_update_branch: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.branches
  SET
    name = CASE WHEN p_input ? 'name'
      THEN coalesce(nullif(trim(p_input->>'name'), ''), name) ELSE name END,
    address = CASE WHEN p_input ? 'address'
      THEN nullif(trim(coalesce(p_input->>'address', '')), '') ELSE address END,
    phone = CASE WHEN p_input ? 'phone'
      THEN nullif(trim(coalesce(p_input->>'phone', '')), '') ELSE phone END,
    email = CASE WHEN p_input ? 'email'
      THEN nullif(trim(coalesce(p_input->>'email', '')), '') ELSE email END,
    settings = CASE WHEN p_input ? 'settings'
      THEN coalesce(p_input->'settings', settings) ELSE settings END
  WHERE id = p_branch_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'branch', p_branch_id::text, 'update',
    v_after.org_id, p_branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_branch(uuid, jsonb, text) TO authenticated;

-- ─── 3. admin_deactivate_branch ────────────────────────────────────────────
-- Refuses to deactivate the last active branch. Idempotent on already
-- inactive rows.

CREATE OR REPLACE FUNCTION public.admin_deactivate_branch(
  p_branch_id uuid,
  p_reason text
) RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.branches;
  v_after public.branches;
  v_active_count int;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_deactivate_branch: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'admin_deactivate_branch: reason is required (min 5 chars)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_before FROM public.branches WHERE id = p_branch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_deactivate_branch: branch % not found', p_branch_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_deactivate_branch: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.is_active = false THEN
    RETURN v_before;
  END IF;

  -- An org without at least one active branch is unusable. Mirror the
  -- tenant-side rule so admin and tenant paths can't paint the org into
  -- a corner.
  SELECT count(*) INTO v_active_count
  FROM public.branches
  WHERE org_id = v_before.org_id AND is_active = true;

  IF v_active_count <= 1 THEN
    RAISE EXCEPTION 'admin_deactivate_branch: cannot deactivate the only active branch — the org needs at least one'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.branches
  SET is_active = false
  WHERE id = p_branch_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'branch', p_branch_id::text, 'deactivate',
    v_after.org_id, p_branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_deactivate_branch(uuid, text) TO authenticated;

-- ─── 4. admin_reactivate_branch ────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_reactivate_branch(
  p_branch_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.branches;
  v_after public.branches;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_reactivate_branch: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.branches WHERE id = p_branch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_reactivate_branch: branch % not found', p_branch_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_reactivate_branch: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.is_active = true THEN
    RETURN v_before;
  END IF;

  UPDATE public.branches
  SET is_active = true
  WHERE id = p_branch_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'branch', p_branch_id::text, 'reactivate',
    v_after.org_id, p_branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_reactivate_branch(uuid, text) TO authenticated;
