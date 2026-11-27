-- ============================================================================
-- STOREPILOT — Human-readable error messages on inventory RPCs
-- ─────────────────────────────────────────────────────────────────────────────
-- The original ship_transfer / receive_transfer / produce_batch RPCs raised
-- exceptions with raw UUIDs and 4-decimal padded numbers ("Insufficient
-- stock at source for product 33691942-... : have 98.0000, need 500.0000").
--
-- This migration:
--   1. Adds public.fmt_qty(numeric) — strips trailing zeros so 98.0000 → "98".
--   2. Rewrites the three RPCs to look up product/branch names and emit
--      messages a cashier can actually act on.
-- ============================================================================

-- ─── 1. Pretty-print numerics ──────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.fmt_qty(q numeric)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN q IS NULL THEN '0'
    -- regex: chop trailing zeros after a decimal point, then a trailing
    -- dot if no decimals remain. Avoids the "98.0000" → "98." edge case.
    ELSE rtrim(rtrim(q::text, '0'), '.')
  END;
$$;

COMMENT ON FUNCTION public.fmt_qty(numeric) IS
  'Format a numeric quantity for end-user messaging. Drops trailing zeros and a trailing decimal point.';

-- ─── 2. ship_transfer — friendly insufficient-stock error ──────────────────

CREATE OR REPLACE FUNCTION public.ship_transfer(p_transfer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_t record;
  v_item record;
  v_inv_id uuid;
  v_inv_qty numeric;
  v_product_name text;
  v_unit text;
  v_branch_name text;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  SELECT * INTO v_t FROM public.transfer_orders WHERE id = p_transfer_id;
  IF v_t.id IS NULL THEN RAISE EXCEPTION 'Transfer not found'; END IF;
  IF v_t.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;
  IF v_t.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft transfers can be shipped (current: %)', v_t.status;
  END IF;

  SELECT name INTO v_branch_name FROM public.branches WHERE id = v_t.source_branch_id;

  -- Validate source stock for every line first; surface the friendliest
  -- message we can build (product name + branch + actual vs needed qty).
  FOR v_item IN
    SELECT * FROM public.transfer_order_items WHERE transfer_id = p_transfer_id
  LOOP
    SELECT id, quantity INTO v_inv_id, v_inv_qty
    FROM public.inventory
    WHERE branch_id = v_t.source_branch_id
      AND product_id = v_item.product_id
      AND variant_id IS NOT DISTINCT FROM v_item.variant_id
    FOR UPDATE;

    IF v_inv_qty IS NULL OR v_inv_qty < v_item.quantity THEN
      SELECT name, unit INTO v_product_name, v_unit
      FROM public.products
      WHERE id = v_item.product_id;

      RAISE EXCEPTION
        'Not enough % at %. Only % % available, but the transfer needs %.',
        COALESCE(v_product_name, 'this item'),
        COALESCE(v_branch_name, 'the source branch'),
        public.fmt_qty(COALESCE(v_inv_qty, 0)),
        COALESCE(v_unit, ''),
        public.fmt_qty(v_item.quantity);
    END IF;
  END LOOP;

  -- Decrement source + log adjustments.
  FOR v_item IN
    SELECT * FROM public.transfer_order_items WHERE transfer_id = p_transfer_id
  LOOP
    UPDATE public.inventory
    SET quantity = quantity - v_item.quantity,
        updated_at = now()
    WHERE branch_id = v_t.source_branch_id
      AND product_id = v_item.product_id
      AND variant_id IS NOT DISTINCT FROM v_item.variant_id;

    INSERT INTO public.stock_adjustments (
      org_id, branch_id, product_id, variant_id, adjusted_by,
      quantity_change, reason, notes
    ) VALUES (
      v_t.org_id, v_t.source_branch_id, v_item.product_id, v_item.variant_id,
      v_caller, -v_item.quantity, 'transfer_out',
      format('Transfer #%s shipped', substring(p_transfer_id::text, 1, 8))
    );
  END LOOP;

  UPDATE public.transfer_orders
  SET status = 'in_transit',
      shipped_at = now(),
      shipped_by = v_caller,
      updated_at = now()
  WHERE id = p_transfer_id;

  RETURN jsonb_build_object('ok', true, 'transfer_id', p_transfer_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.ship_transfer(uuid) TO authenticated;

-- ─── 3. receive_transfer — friendlier validation message ───────────────────

CREATE OR REPLACE FUNCTION public.receive_transfer(
  p_transfer_id uuid,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_t record;
  v_line jsonb;
  v_item_id uuid;
  v_received numeric;
  v_db_item record;
  v_existing_id uuid;
  v_product_name text;
  v_unit text;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  SELECT * INTO v_t FROM public.transfer_orders WHERE id = p_transfer_id;
  IF v_t.id IS NULL THEN RAISE EXCEPTION 'Transfer not found'; END IF;
  IF v_t.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;
  IF v_t.status <> 'in_transit' THEN
    RAISE EXCEPTION 'Only in-transit transfers can be received';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'No items were provided to receive';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_id := (v_line->>'item_id')::uuid;
    v_received := COALESCE((v_line->>'received_qty')::numeric, 0);

    SELECT * INTO v_db_item FROM public.transfer_order_items
    WHERE id = v_item_id AND transfer_id = p_transfer_id;
    IF v_db_item.id IS NULL THEN
      RAISE EXCEPTION 'A line on the transfer could not be found. Please refresh and try again.';
    END IF;

    IF v_received < 0 OR v_received > v_db_item.quantity THEN
      SELECT name, unit INTO v_product_name, v_unit
      FROM public.products WHERE id = v_db_item.product_id;
      RAISE EXCEPTION
        'Received quantity for % must be between 0 and % %.',
        COALESCE(v_product_name, 'this item'),
        public.fmt_qty(v_db_item.quantity),
        COALESCE(v_unit, '');
    END IF;

    UPDATE public.transfer_order_items
    SET received_qty = v_received
    WHERE id = v_item_id;

    IF v_received > 0 THEN
      SELECT id INTO v_existing_id
      FROM public.inventory
      WHERE branch_id = v_t.destination_branch_id
        AND product_id = v_db_item.product_id
        AND variant_id IS NOT DISTINCT FROM v_db_item.variant_id;

      IF v_existing_id IS NOT NULL THEN
        UPDATE public.inventory
        SET quantity = quantity + v_received,
            updated_at = now()
        WHERE id = v_existing_id;
      ELSE
        INSERT INTO public.inventory (
          org_id, branch_id, product_id, variant_id, quantity
        ) VALUES (
          v_t.org_id, v_t.destination_branch_id, v_db_item.product_id,
          v_db_item.variant_id, v_received
        );
      END IF;

      INSERT INTO public.stock_adjustments (
        org_id, branch_id, product_id, variant_id, adjusted_by,
        quantity_change, reason, notes
      ) VALUES (
        v_t.org_id, v_t.destination_branch_id, v_db_item.product_id,
        v_db_item.variant_id, v_caller, v_received, 'transfer_in',
        format('Transfer #%s received', substring(p_transfer_id::text, 1, 8))
      );
    END IF;
  END LOOP;

  UPDATE public.transfer_orders
  SET status = 'received',
      received_at = now(),
      received_by = v_caller,
      updated_at = now()
  WHERE id = p_transfer_id;

  RETURN jsonb_build_object('ok', true, 'transfer_id', p_transfer_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.receive_transfer(uuid, jsonb) TO authenticated;

-- ─── 4. produce_batch — friendly ingredient-shortage message ──────────────

CREATE OR REPLACE FUNCTION public.produce_batch(
  p_recipe_id uuid,
  p_branch_id uuid,
  p_batches numeric DEFAULT 1,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_recipe record;
  v_ingredient record;
  v_required numeric;
  v_inv_qty numeric;
  v_inv_id uuid;
  v_output_qty numeric;
  v_batch_id uuid;
  v_product_name text;
  v_unit text;
  v_branch_name text;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  IF p_batches IS NULL OR p_batches <= 0 THEN
    RAISE EXCEPTION 'Number of batches must be greater than 0';
  END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  SELECT * INTO v_recipe FROM public.production_recipes WHERE id = p_recipe_id;
  IF v_recipe.id IS NULL THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  IF v_recipe.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;
  IF NOT v_recipe.is_active THEN RAISE EXCEPTION 'This recipe is inactive'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.branches WHERE id = p_branch_id AND org_id = v_caller_org
  ) THEN
    RAISE EXCEPTION 'Branch not found in your organisation';
  END IF;

  SELECT name INTO v_branch_name FROM public.branches WHERE id = p_branch_id;

  -- Validate ingredient stock first.
  FOR v_ingredient IN
    SELECT * FROM public.production_recipe_items WHERE recipe_id = p_recipe_id
  LOOP
    v_required := v_ingredient.quantity * p_batches;
    SELECT id, quantity INTO v_inv_id, v_inv_qty
    FROM public.inventory
    WHERE branch_id = p_branch_id
      AND product_id = v_ingredient.product_id
      AND variant_id IS NOT DISTINCT FROM v_ingredient.variant_id
    FOR UPDATE;

    IF v_inv_qty IS NULL OR v_inv_qty < v_required THEN
      SELECT name, unit INTO v_product_name, v_unit
      FROM public.products WHERE id = v_ingredient.product_id;
      RAISE EXCEPTION
        'Not enough % at %. Only % % available, but this batch needs %.',
        COALESCE(v_product_name, 'an ingredient'),
        COALESCE(v_branch_name, 'this branch'),
        public.fmt_qty(COALESCE(v_inv_qty, 0)),
        COALESCE(v_unit, ''),
        public.fmt_qty(v_required);
    END IF;
  END LOOP;

  -- Deduct ingredients + log adjustments.
  FOR v_ingredient IN
    SELECT * FROM public.production_recipe_items WHERE recipe_id = p_recipe_id
  LOOP
    v_required := v_ingredient.quantity * p_batches;

    UPDATE public.inventory
    SET quantity = quantity - v_required, updated_at = now()
    WHERE branch_id = p_branch_id
      AND product_id = v_ingredient.product_id
      AND variant_id IS NOT DISTINCT FROM v_ingredient.variant_id;

    INSERT INTO public.stock_adjustments (
      org_id, branch_id, product_id, variant_id, adjusted_by,
      quantity_change, reason, notes
    ) VALUES (
      v_caller_org, p_branch_id, v_ingredient.product_id, v_ingredient.variant_id,
      v_caller, -v_required, 'production_out',
      format('Production batch (recipe %s)', substring(p_recipe_id::text, 1, 8))
    );
  END LOOP;

  -- Increment output stock.
  v_output_qty := v_recipe.yield_quantity * p_batches;

  SELECT id INTO v_inv_id
  FROM public.inventory
  WHERE branch_id = p_branch_id
    AND product_id = v_recipe.product_id
    AND variant_id IS NOT DISTINCT FROM v_recipe.variant_id;

  IF v_inv_id IS NOT NULL THEN
    UPDATE public.inventory
    SET quantity = quantity + v_output_qty, updated_at = now()
    WHERE id = v_inv_id;
  ELSE
    INSERT INTO public.inventory (
      org_id, branch_id, product_id, variant_id, quantity
    ) VALUES (
      v_caller_org, p_branch_id, v_recipe.product_id, v_recipe.variant_id,
      v_output_qty
    );
  END IF;

  INSERT INTO public.stock_adjustments (
    org_id, branch_id, product_id, variant_id, adjusted_by,
    quantity_change, reason, notes
  ) VALUES (
    v_caller_org, p_branch_id, v_recipe.product_id, v_recipe.variant_id,
    v_caller, v_output_qty, 'production_in',
    format('Production batch yield (recipe %s)', substring(p_recipe_id::text, 1, 8))
  );

  INSERT INTO public.production_batches (
    org_id, branch_id, recipe_id, batches, output_quantity, produced_by, notes
  ) VALUES (
    v_caller_org, p_branch_id, p_recipe_id, p_batches, v_output_qty, v_caller, p_notes
  )
  RETURNING id INTO v_batch_id;

  RETURN jsonb_build_object(
    'ok', true,
    'batch_id', v_batch_id,
    'output_quantity', v_output_qty
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.produce_batch(uuid, uuid, numeric, text) TO authenticated;
