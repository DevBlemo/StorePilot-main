-- ============================================================================
-- STOREPILOT — Admin-initiated staff CRUD
-- ─────────────────────────────────────────────────────────────────────────────
-- Third entity in the series. Staff = rows in `public.profiles`, which
-- joins to `auth.users`. Admin scope:
--
--   * admin_update_staff       — first_name, last_name, phone, branch_id
--   * admin_change_staff_role  — re-assigns role (with owner protection)
--   * admin_suspend_staff      — is_active=false
--   * admin_reactivate_staff   — is_active=true
--
-- OUT of scope for this pass:
--   * Invite/create staff via admin — needs a temp-password return + email
--     UX; deferred to a follow-up. Tenant org admins keep invite_employee.
--   * Email change — auth.users.email mutation is tricky (re-confirmation,
--     identities row). Deferred.
--   * PIN management — tenant flow already adequate; not a common admin
--     intervention.
--   * Password reset — handled at the action layer (no DB function needed)
--     via supabase.auth.admin.generateLink/resetPasswordForEmail.
--
-- Owner protection (mirrors the enforce_owner_rules trigger / existing
-- updateEmployeeRoleAction):
--   * Cannot change role of the *only* Owner.
--   * Cannot suspend the *only* Owner.
--   * Cannot promote anyone to Owner via this admin path (transfer-of-
--     ownership stays a separate, intentionally-hard flow).
-- ============================================================================

-- ─── 1. admin_update_staff ─────────────────────────────────────────────────
-- Partial update for non-sensitive fields. Role + active flag have their
-- own dedicated RPCs so this one stays simple and auditable.

CREATE OR REPLACE FUNCTION public.admin_update_staff(
  p_user_id uuid,
  p_input jsonb,
  p_reason text DEFAULT NULL
) RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.profiles;
  v_after public.profiles;
  v_new_branch uuid;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_update_staff: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_update_staff: user % not found', p_user_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_update_staff: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Optional primary branch change — must belong to the same org.
  IF p_input ? 'branch_id' THEN
    v_new_branch := nullif(p_input->>'branch_id', '')::uuid;
    IF v_new_branch IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.branches
         WHERE id = v_new_branch AND org_id = v_before.org_id
       )
    THEN
      RAISE EXCEPTION 'admin_update_staff: branch % does not belong to user''s org',
        v_new_branch
        USING ERRCODE = 'foreign_key_violation';
    END IF;
  END IF;

  UPDATE public.profiles
  SET
    first_name = CASE WHEN p_input ? 'first_name'
      THEN coalesce(nullif(trim(p_input->>'first_name'), ''), first_name) ELSE first_name END,
    last_name = CASE WHEN p_input ? 'last_name'
      THEN coalesce(nullif(trim(p_input->>'last_name'), ''), last_name) ELSE last_name END,
    phone = CASE WHEN p_input ? 'phone'
      THEN nullif(trim(coalesce(p_input->>'phone', '')), '') ELSE phone END,
    branch_id = CASE WHEN p_input ? 'branch_id'
      THEN nullif(p_input->>'branch_id', '')::uuid ELSE branch_id END
  WHERE id = p_user_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'staff', p_user_id::text, 'update',
    v_after.org_id, v_after.branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_staff(uuid, jsonb, text) TO authenticated;

-- ─── 2. admin_change_staff_role ────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_change_staff_role(
  p_user_id uuid,
  p_new_role text,
  p_reason text
) RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.profiles;
  v_after public.profiles;
  v_owner_count int;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_change_staff_role: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'admin_change_staff_role: reason is required (min 5 chars)'
      USING ERRCODE = 'check_violation';
  END IF;

  IF lower(coalesce(p_new_role, '')) = 'owner' THEN
    RAISE EXCEPTION 'admin_change_staff_role: cannot assign Owner via admin path — use a transfer-ownership flow'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_before FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_change_staff_role: user % not found', p_user_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_change_staff_role: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Don't strand an org without an Owner.
  IF lower(v_before.role::text) = 'owner' THEN
    SELECT count(*) INTO v_owner_count
    FROM public.profiles
    WHERE org_id = v_before.org_id
      AND lower(role::text) = 'owner'
      AND is_active = true;
    IF v_owner_count <= 1 THEN
      RAISE EXCEPTION 'admin_change_staff_role: cannot change role — this is the only active Owner of the organisation'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  UPDATE public.profiles
  SET role = p_new_role
  WHERE id = p_user_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'staff', p_user_id::text, 'role_change',
    v_after.org_id, v_after.branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_change_staff_role(uuid, text, text) TO authenticated;

-- ─── 3. admin_suspend_staff ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_suspend_staff(
  p_user_id uuid,
  p_reason text
) RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.profiles;
  v_after public.profiles;
  v_owner_count int;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_suspend_staff: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'admin_suspend_staff: reason is required (min 5 chars)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_before FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_suspend_staff: user % not found', p_user_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_suspend_staff: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.is_active = false THEN
    RETURN v_before;
  END IF;

  IF lower(v_before.role::text) = 'owner' THEN
    SELECT count(*) INTO v_owner_count
    FROM public.profiles
    WHERE org_id = v_before.org_id
      AND lower(role::text) = 'owner'
      AND is_active = true;
    IF v_owner_count <= 1 THEN
      RAISE EXCEPTION 'admin_suspend_staff: cannot suspend the only active Owner of the organisation'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  UPDATE public.profiles
  SET is_active = false
  WHERE id = p_user_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'staff', p_user_id::text, 'suspend',
    v_after.org_id, v_after.branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_suspend_staff(uuid, text) TO authenticated;

-- ─── 4. admin_reactivate_staff ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_reactivate_staff(
  p_user_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.profiles;
  v_after public.profiles;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_reactivate_staff: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_reactivate_staff: user % not found', p_user_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_reactivate_staff: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.is_active = true THEN
    RETURN v_before;
  END IF;

  UPDATE public.profiles
  SET is_active = true
  WHERE id = p_user_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'staff', p_user_id::text, 'reactivate',
    v_after.org_id, v_after.branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_reactivate_staff(uuid, text) TO authenticated;
