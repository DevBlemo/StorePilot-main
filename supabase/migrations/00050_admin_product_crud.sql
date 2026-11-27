-- ============================================================================
-- STOREPILOT — Admin-initiated product CRUD
-- ─────────────────────────────────────────────────────────────────────────────
-- Second entity in the "platform admin can edit tenant data" series. Mirrors
-- the customer pattern (00049):
--
--   * Support tier + active support session at function entry
--   * Audit via record_platform_audit (before/after JSON)
--   * Quota bypass on create — recorded in metadata
--
-- Products already carry an `is_active` boolean — that IS the
-- archive/restore flag. No new column needed; the tenant `product_tenant`
-- policy from 00001 doesn't filter by `is_active`, so tenant code already
-- decides whether to show inactive rows (the catalog UI filters them out,
-- reporting/loyalty joins include them). Admin archive flips the flag;
-- admin restore flips it back.
--
-- Branch immutability: admin_update_product does NOT allow changing
-- branch_id. Cross-branch migration of products has inventory
-- implications we don't want to do silently. If a customer needs that,
-- it's a dedicated RPC + reconciliation work — not free-form edit.
-- ============================================================================

-- ─── 1. admin_create_product ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_create_product(
  p_org_id uuid,
  p_branch_id uuid,
  p_input jsonb,
  p_reason text DEFAULT NULL
) RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_after public.products;
  v_name text;
  v_base_price numeric;
  v_category_id uuid;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_create_product: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT public.has_active_support_session(p_org_id) THEN
    RAISE EXCEPTION 'admin_create_product: requires an active support session for org %', p_org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.organisations
    WHERE id = p_org_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'admin_create_product: org % not found or archived', p_org_id
      USING ERRCODE = 'no_data_found';
  END IF;

  -- Branch must belong to the target org. The FK alone doesn't prevent
  -- cross-org branch insertion — we enforce it here.
  IF NOT EXISTS (
    SELECT 1 FROM public.branches WHERE id = p_branch_id AND org_id = p_org_id
  ) THEN
    RAISE EXCEPTION 'admin_create_product: branch % does not belong to org %',
      p_branch_id, p_org_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  v_name := nullif(trim(coalesce(p_input->>'name', '')), '');
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'admin_create_product: name is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_base_price := coalesce((p_input->>'base_price')::numeric, 0);
  IF v_base_price < 0 THEN
    RAISE EXCEPTION 'admin_create_product: base_price must be non-negative'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Optional category — must be scoped to the same branch (00041 made
  -- categories branch-scoped).
  v_category_id := nullif(p_input->>'category_id', '')::uuid;
  IF v_category_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.categories
      WHERE id = v_category_id
        AND org_id = p_org_id
        AND branch_id = p_branch_id
    ) THEN
      RAISE EXCEPTION 'admin_create_product: category % not valid for branch %',
        v_category_id, p_branch_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;
  END IF;

  INSERT INTO public.products (
    org_id,
    branch_id,
    category_id,
    name,
    description,
    sku,
    barcode,
    base_price,
    cost_price,
    tax_rate,
    unit,
    track_inventory,
    track_expiry,
    is_active
  ) VALUES (
    p_org_id,
    p_branch_id,
    v_category_id,
    v_name,
    nullif(trim(coalesce(p_input->>'description', '')), ''),
    nullif(trim(coalesce(p_input->>'sku', '')), ''),
    nullif(trim(coalesce(p_input->>'barcode', '')), ''),
    v_base_price,
    coalesce((p_input->>'cost_price')::numeric, 0),
    coalesce((p_input->>'tax_rate')::numeric, 0),
    coalesce(nullif(trim(coalesce(p_input->>'unit', '')), ''), 'each'),
    coalesce((p_input->>'track_inventory')::boolean, true),
    coalesce((p_input->>'track_expiry')::boolean, false),
    true
  )
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'product', v_after.id::text, 'create',
    p_org_id, p_branch_id,
    NULL, to_jsonb(v_after), p_reason,
    jsonb_build_object('quota_bypass', true)
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_create_product(uuid, uuid, jsonb, text) TO authenticated;

-- ─── 2. admin_update_product ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_update_product(
  p_product_id uuid,
  p_input jsonb,
  p_reason text DEFAULT NULL
) RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.products;
  v_after public.products;
  v_new_category uuid;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_update_product: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_update_product: product % not found', p_product_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_update_product: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Category change: must stay in the same branch as the product.
  IF p_input ? 'category_id' THEN
    v_new_category := nullif(p_input->>'category_id', '')::uuid;
    IF v_new_category IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.categories
         WHERE id = v_new_category
           AND org_id = v_before.org_id
           AND branch_id = v_before.branch_id
       )
    THEN
      RAISE EXCEPTION 'admin_update_product: category % not valid for product''s branch',
        v_new_category
        USING ERRCODE = 'foreign_key_violation';
    END IF;
  END IF;

  UPDATE public.products
  SET
    name = CASE WHEN p_input ? 'name'
      THEN coalesce(nullif(trim(p_input->>'name'), ''), name) ELSE name END,
    description = CASE WHEN p_input ? 'description'
      THEN nullif(trim(coalesce(p_input->>'description', '')), '') ELSE description END,
    sku = CASE WHEN p_input ? 'sku'
      THEN nullif(trim(coalesce(p_input->>'sku', '')), '') ELSE sku END,
    barcode = CASE WHEN p_input ? 'barcode'
      THEN nullif(trim(coalesce(p_input->>'barcode', '')), '') ELSE barcode END,
    category_id = CASE WHEN p_input ? 'category_id'
      THEN nullif(p_input->>'category_id', '')::uuid ELSE category_id END,
    base_price = CASE WHEN p_input ? 'base_price'
      THEN GREATEST(coalesce((p_input->>'base_price')::numeric, base_price), 0) ELSE base_price END,
    cost_price = CASE WHEN p_input ? 'cost_price'
      THEN GREATEST(coalesce((p_input->>'cost_price')::numeric, cost_price), 0) ELSE cost_price END,
    tax_rate = CASE WHEN p_input ? 'tax_rate'
      THEN GREATEST(coalesce((p_input->>'tax_rate')::numeric, tax_rate), 0) ELSE tax_rate END,
    unit = CASE WHEN p_input ? 'unit'
      THEN coalesce(nullif(trim(p_input->>'unit'), ''), unit) ELSE unit END,
    track_inventory = CASE WHEN p_input ? 'track_inventory'
      THEN coalesce((p_input->>'track_inventory')::boolean, track_inventory) ELSE track_inventory END,
    track_expiry = CASE WHEN p_input ? 'track_expiry'
      THEN coalesce((p_input->>'track_expiry')::boolean, track_expiry) ELSE track_expiry END
  WHERE id = p_product_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'product', p_product_id::text, 'update',
    v_after.org_id, v_after.branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_product(uuid, jsonb, text) TO authenticated;

-- ─── 3. admin_archive_product ──────────────────────────────────────────────
-- Sets is_active=false. Idempotent.

CREATE OR REPLACE FUNCTION public.admin_archive_product(
  p_product_id uuid,
  p_reason text
) RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.products;
  v_after public.products;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_archive_product: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'admin_archive_product: reason is required (min 5 chars)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_before FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_archive_product: product % not found', p_product_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_archive_product: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.is_active = false THEN
    RETURN v_before;
  END IF;

  UPDATE public.products
  SET is_active = false
  WHERE id = p_product_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'product', p_product_id::text, 'archive',
    v_after.org_id, v_after.branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_archive_product(uuid, text) TO authenticated;

-- ─── 4. admin_restore_product ──────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_restore_product(
  p_product_id uuid,
  p_reason text DEFAULT NULL
) RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.products;
  v_after public.products;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_restore_product: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_before FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_restore_product: product % not found', p_product_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_before.org_id) THEN
    RAISE EXCEPTION 'admin_restore_product: requires an active support session for org %', v_before.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_before.is_active = true THEN
    RETURN v_before;
  END IF;

  UPDATE public.products
  SET is_active = true
  WHERE id = p_product_id
  RETURNING * INTO v_after;

  PERFORM public.record_platform_audit(
    'product', p_product_id::text, 'restore',
    v_after.org_id, v_after.branch_id,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_restore_product(uuid, text) TO authenticated;
