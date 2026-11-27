-- ============================================================================
-- STOREPILOT — Admin-initiated customer CRUD (foundation + customers)
-- ─────────────────────────────────────────────────────────────────────────────
-- First entity in the "platform admin can edit tenant data" series. Mirrors
-- the established admin_* RPC pattern (00042/00046):
--
--   * SECURITY DEFINER functions, called via the admin's regular client
--   * Tier check at function entry (support+)
--   * Active support session for the target org required at function entry
--     (the read-side already requires this via has_active_support_session;
--      writes must clear the same bar)
--   * Every mutation routes through record_platform_audit so the tenant
--     sees the change in their own audit timeline
--   * Plan quotas are NOT enforced for admin writes — bypass is recorded
--     in the audit metadata so it's visible after the fact
--
-- Schema change: customers.deleted_at (soft-delete; mirrors the
-- organisations soft-delete pattern from 00045). Orders' customer_id
-- FK is ON DELETE SET NULL, but tenant reporting + loyalty rules need
-- the row to stick around, so we soft-archive instead of hard-deleting.
-- ============================================================================

-- ─── 1. customers.deleted_at COLUMN ────────────────────────────────────────

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

COMMENT ON COLUMN public.customers.deleted_at IS
  'Soft-archive timestamp. NULL = active. Set by admin_archive_customer. Tenant tables hide archived rows from normal reads via the customer_tenant policy below; loyalty + reporting joins still resolve because the row is intact.';

CREATE INDEX IF NOT EXISTS idx_customers_deleted
  ON public.customers(org_id, deleted_at)
  WHERE deleted_at IS NULL;

-- ─── 2. TIGHTEN TENANT RLS TO HIDE ARCHIVED CUSTOMERS ──────────────────────
-- The existing FOR ALL policy (00001) lets tenants do anything to their
-- own customers. Split it so archived rows are read-only from the tenant
-- side (joins still work, but a "list customers" query won't surface
-- them). Admin restore is the only path back to active.

DROP POLICY IF EXISTS customer_tenant ON public.customers;

CREATE POLICY customer_tenant_select ON public.customers
  FOR SELECT TO authenticated
  USING (
    org_id = public.get_tenant_id()
    AND deleted_at IS NULL
  );

CREATE POLICY customer_tenant_modify ON public.customers
  FOR ALL TO authenticated
  USING (
    org_id = public.get_tenant_id()
    AND deleted_at IS NULL
  )
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND deleted_at IS NULL
  );

-- The session-gated admin read policy from 00046 still applies. It
-- doesn't filter by deleted_at — admins SHOULD see archived rows
-- (they're the ones who can restore them).

-- ─── 3. admin_create_customer ──────────────────────────────────────────────
-- Input as jsonb so we can grow the field set without changing the
-- signature. Only known keys are consumed; everything else is ignored.

CREATE OR REPLACE FUNCTION public.admin_create_customer(
  p_org_id uuid,
  p_input jsonb,
  p_reason text DEFAULT NULL
) RETURNS public.customers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_after public.customers;
  v_name text;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_create_customer: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT public.has_active_support_session(p_org_id) THEN
    RAISE EXCEPTION 'admin_create_customer: requires an active support session for org %', p_org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.organisations
    WHERE id = p_org_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'admin_create_customer: org % not found or archived', p_org_id
      USING ERRCODE = 'no_data_found';
  END IF;

  v_name := nullif(trim(coalesce(p_input->>'name', '')), '');
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'admin_create_customer: name is required'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.customers (
    org_id,
    name,
    email,
    phone,
    address,
    business_name,
    tax_id,
    credit_limit,
    loyalty_tier,
    notes
  ) VALUES (
    p_org_id,
    v_name,
    nullif(trim(coalesce(p_input->>'email', '')), ''),
    nullif(trim(coalesce(p_input->>'phone', '')), ''),
    nullif(trim(coalesce(p_input->>'address', '')), ''),
    nullif(trim(coalesce(p_input->>'business_name', '')), ''),
    nullif(trim(coalesce(p_input->>'tax_id', '')), ''),
    coalesce((p_input->>'credit_limit')::numeric, 0),
    coalesce(nullif(trim(coalesce(p_input->>'loyalty_tier', '')), ''), 'bronze'),
    nullif(trim(coalesce(p_input->>'notes', '')), '')
  )
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'customer', v_after.id::text, 'create',
    p_org_id, NULL,
    NULL, to_jsonb(v_after), p_reason,
    jsonb_build_object('quota_bypass', true)
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_create_customer(uuid, jsonb, text) TO authenticated;

-- ─── 4. admin_update_customer ──────────────────────────────────────────────
-- Partial update — only keys present in p_input are touched. Numeric
-- fields and balances are intentionally OUT of scope: outstanding_balance
-- and loyalty_points are derived from orders/ledgers, not free-text. If
-- an admin needs to correct those, that's a separate RPC with stronger
-- justification (future work).

CREATE OR REPLACE FUNCTION public.admin_update_customer(
  p_customer_id uuid,
  p_input jsonb,
  p_reason text DEFAULT NULL
) RETURNS public.customers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.customers;
  v_after public.customers;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_update_customer: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.customers WHERE id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_update_customer: customer % not found', p_customer_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_update_customer: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.customers
  SET
    name = CASE WHEN p_input ? 'name'
      THEN coalesce(nullif(trim(p_input->>'name'), ''), name) ELSE name END,
    email = CASE WHEN p_input ? 'email'
      THEN nullif(trim(coalesce(p_input->>'email', '')), '') ELSE email END,
    phone = CASE WHEN p_input ? 'phone'
      THEN nullif(trim(coalesce(p_input->>'phone', '')), '') ELSE phone END,
    address = CASE WHEN p_input ? 'address'
      THEN nullif(trim(coalesce(p_input->>'address', '')), '') ELSE address END,
    business_name = CASE WHEN p_input ? 'business_name'
      THEN nullif(trim(coalesce(p_input->>'business_name', '')), '') ELSE business_name END,
    tax_id = CASE WHEN p_input ? 'tax_id'
      THEN nullif(trim(coalesce(p_input->>'tax_id', '')), '') ELSE tax_id END,
    credit_limit = CASE WHEN p_input ? 'credit_limit'
      THEN coalesce((p_input->>'credit_limit')::numeric, credit_limit) ELSE credit_limit END,
    loyalty_tier = CASE WHEN p_input ? 'loyalty_tier'
      THEN coalesce(nullif(trim(p_input->>'loyalty_tier'), ''), loyalty_tier) ELSE loyalty_tier END,
    notes = CASE WHEN p_input ? 'notes'
      THEN nullif(trim(coalesce(p_input->>'notes', '')), '') ELSE notes END
  WHERE id = p_customer_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'customer', p_customer_id::text, 'update',
    v_after.org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_customer(uuid, jsonb, text) TO authenticated;

-- ─── 5. admin_archive_customer ─────────────────────────────────────────────
-- Soft-delete. Idempotent on already-archived rows.

CREATE OR REPLACE FUNCTION public.admin_archive_customer(
  p_customer_id uuid,
  p_reason text
) RETURNS public.customers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.customers;
  v_after public.customers;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_archive_customer: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'admin_archive_customer: reason is required (min 5 chars)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_before FROM public.customers WHERE id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_archive_customer: customer % not found', p_customer_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_archive_customer: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.deleted_at IS NOT NULL THEN
    RETURN v_before;
  END IF;

  UPDATE public.customers
  SET deleted_at = now()
  WHERE id = p_customer_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'customer', p_customer_id::text, 'archive',
    v_after.org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_archive_customer(uuid, text) TO authenticated;

-- ─── 6. admin_restore_customer ─────────────────────────────────────────────
-- Reverse soft-delete. Reason optional (less destructive direction).

CREATE OR REPLACE FUNCTION public.admin_restore_customer(
  p_customer_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.customers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.customers;
  v_after public.customers;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_restore_customer: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.customers WHERE id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_restore_customer: customer % not found', p_customer_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_restore_customer: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.deleted_at IS NULL THEN
    RETURN v_before;
  END IF;

  UPDATE public.customers
  SET deleted_at = NULL
  WHERE id = p_customer_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'customer', p_customer_id::text, 'restore',
    v_after.org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_restore_customer(uuid, text) TO authenticated;
