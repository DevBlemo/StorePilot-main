-- ============================================================================
-- STOREPILOT — Inventory extensions
-- ─────────────────────────────────────────────────────────────────────────────
-- Adds three first-class inventory workflows:
--
--   1. Transfer orders   — move stock between branches with a documented,
--                          two-leg adjustment trail (transfer_out at source,
--                          transfer_in at destination on receipt).
--   2. Stock takes       — full or partial counts; system records expected vs
--                          counted qty per line and posts a single net
--                          count_correction adjustment when the count is
--                          submitted.
--   3. Production / BOM  — recipes (parent product made of N child components)
--                          and produce-batch action that deducts ingredients
--                          and increments output stock atomically.
--
-- New adjustment_reason values are added so existing audit trails widen
-- rather than fork into a parallel system.
-- ============================================================================

-- ─── 0. Widen adjustment_reason enum ───────────────────────────────────────
-- Existing values: damage, theft, count_correction, return, transfer_in,
-- transfer_out, received, other. Add: production_in, production_out (BOM
-- output increase / ingredient decrease) and stocktake (synonym kept; we
-- continue to use count_correction for back-compat).

ALTER TYPE public.adjustment_reason ADD VALUE IF NOT EXISTS 'production_in';
ALTER TYPE public.adjustment_reason ADD VALUE IF NOT EXISTS 'production_out';

-- ───────────────────────────────────────────────────────────────────────────
-- 1. TRANSFER ORDERS
-- ───────────────────────────────────────────────────────────────────────────

CREATE TYPE public.transfer_status AS ENUM (
  'draft',         -- created but not shipped (no stock moved yet)
  'in_transit',    -- shipped from source (source stock decremented)
  'received',      -- arrived at destination (destination stock incremented)
  'cancelled'
);

CREATE TABLE public.transfer_orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  source_branch_id      uuid NOT NULL REFERENCES public.branches(id),
  destination_branch_id uuid NOT NULL REFERENCES public.branches(id),
  status          public.transfer_status NOT NULL DEFAULT 'draft',
  created_by      uuid NOT NULL REFERENCES public.profiles(id),
  shipped_by      uuid REFERENCES public.profiles(id),
  received_by     uuid REFERENCES public.profiles(id),
  shipped_at      timestamptz,
  received_at     timestamptz,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (source_branch_id <> destination_branch_id)
);

CREATE TABLE public.transfer_order_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id     uuid NOT NULL REFERENCES public.transfer_orders(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES public.products(id),
  variant_id      uuid REFERENCES public.product_variants(id),
  quantity        numeric(12, 4) NOT NULL CHECK (quantity > 0),
  /** Quantity actually received at destination — may be < quantity if there
      were damages in transit. NULL until receipt is recorded. */
  received_qty    numeric(12, 4),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_transfer_orders_org ON public.transfer_orders(org_id, created_at DESC);
CREATE INDEX idx_transfer_orders_source ON public.transfer_orders(source_branch_id);
CREATE INDEX idx_transfer_orders_dest ON public.transfer_orders(destination_branch_id);
CREATE INDEX idx_transfer_orders_status ON public.transfer_orders(org_id, status);
CREATE INDEX idx_transfer_items_transfer ON public.transfer_order_items(transfer_id);

ALTER TABLE public.transfer_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfer_order_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY transfer_tenant ON public.transfer_orders
  FOR ALL
  USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

CREATE POLICY transfer_item_tenant ON public.transfer_order_items
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.transfer_orders t
      WHERE t.id = transfer_id AND t.org_id = public.get_tenant_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.transfer_orders t
      WHERE t.id = transfer_id AND t.org_id = public.get_tenant_id()
    )
  );

DROP TRIGGER IF EXISTS audit_log_trigger ON public.transfer_orders;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.transfer_orders
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

-- transfer_order_items has no org_id column, so the audit trigger needs a
-- different parent-resolution path. Skip auditing items — the parent's
-- updated_at bump captures any meaningful change.

-- ─── RPC: ship_transfer  — moves stock out of the source branch ───────────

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

  -- Validate source stock for every line first.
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
      RAISE EXCEPTION 'Insufficient stock at source for product %: have %, need %',
        v_item.product_id, COALESCE(v_inv_qty, 0), v_item.quantity;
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

-- ─── RPC: receive_transfer — moves stock into destination ──────────────────
-- Accepts an array of {item_id, received_qty} so partial receipts can be
-- recorded if some items arrived damaged/short.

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
    RAISE EXCEPTION 'p_items must be a JSON array of {item_id, received_qty}';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_id := (v_line->>'item_id')::uuid;
    v_received := COALESCE((v_line->>'received_qty')::numeric, 0);

    SELECT * INTO v_db_item FROM public.transfer_order_items
    WHERE id = v_item_id AND transfer_id = p_transfer_id;
    IF v_db_item.id IS NULL THEN
      RAISE EXCEPTION 'Transfer item % not found on this transfer', v_item_id;
    END IF;

    IF v_received < 0 OR v_received > v_db_item.quantity THEN
      RAISE EXCEPTION 'received_qty must be between 0 and %', v_db_item.quantity;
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

-- ─── RPC: cancel_transfer — only allowed in draft or in_transit ────────────
-- Cancelling an in_transit transfer reverses the source-side decrement so
-- stock isn't lost. No-op for draft.

CREATE OR REPLACE FUNCTION public.cancel_transfer(p_transfer_id uuid)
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
  v_existing_id uuid;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  SELECT * INTO v_t FROM public.transfer_orders WHERE id = p_transfer_id;
  IF v_t.id IS NULL THEN RAISE EXCEPTION 'Transfer not found'; END IF;
  IF v_t.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;

  IF v_t.status NOT IN ('draft', 'in_transit') THEN
    RAISE EXCEPTION 'Only draft or in-transit transfers can be cancelled';
  END IF;

  IF v_t.status = 'in_transit' THEN
    FOR v_item IN
      SELECT * FROM public.transfer_order_items WHERE transfer_id = p_transfer_id
    LOOP
      SELECT id INTO v_existing_id
      FROM public.inventory
      WHERE branch_id = v_t.source_branch_id
        AND product_id = v_item.product_id
        AND variant_id IS NOT DISTINCT FROM v_item.variant_id;

      IF v_existing_id IS NOT NULL THEN
        UPDATE public.inventory
        SET quantity = quantity + v_item.quantity, updated_at = now()
        WHERE id = v_existing_id;
      ELSE
        INSERT INTO public.inventory (
          org_id, branch_id, product_id, variant_id, quantity
        ) VALUES (
          v_t.org_id, v_t.source_branch_id, v_item.product_id,
          v_item.variant_id, v_item.quantity
        );
      END IF;

      INSERT INTO public.stock_adjustments (
        org_id, branch_id, product_id, variant_id, adjusted_by,
        quantity_change, reason, notes
      ) VALUES (
        v_t.org_id, v_t.source_branch_id, v_item.product_id, v_item.variant_id,
        v_caller, v_item.quantity, 'transfer_in',
        format('Transfer #%s cancelled — reversed', substring(p_transfer_id::text, 1, 8))
      );
    END LOOP;
  END IF;

  UPDATE public.transfer_orders
  SET status = 'cancelled', updated_at = now()
  WHERE id = p_transfer_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.cancel_transfer(uuid) TO authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- 2. STOCK TAKES (Inventory Counts)
-- ───────────────────────────────────────────────────────────────────────────

CREATE TYPE public.stock_take_status AS ENUM (
  'draft',          -- being counted
  'submitted',      -- finalised; net adjustments posted
  'cancelled'
);

CREATE TABLE public.stock_takes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES public.branches(id),
  status          public.stock_take_status NOT NULL DEFAULT 'draft',
  /** Optional category scope. NULL = full-branch count. */
  category_id     uuid REFERENCES public.categories(id),
  created_by      uuid NOT NULL REFERENCES public.profiles(id),
  submitted_by    uuid REFERENCES public.profiles(id),
  submitted_at    timestamptz,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.stock_take_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_take_id   uuid NOT NULL REFERENCES public.stock_takes(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES public.products(id),
  variant_id      uuid REFERENCES public.product_variants(id),
  /** Snapshot of expected qty at the time the line was added. Lets us show
      a stable variance even if other transactions move stock during the count. */
  expected_qty    numeric(12, 4) NOT NULL,
  counted_qty     numeric(12, 4),
  /** True once the cashier has actually scanned/typed a count for this line. */
  is_counted      boolean NOT NULL DEFAULT false,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stock_take_id, product_id, variant_id)
);

CREATE INDEX idx_stock_takes_org ON public.stock_takes(org_id, created_at DESC);
CREATE INDEX idx_stock_takes_branch ON public.stock_takes(branch_id);
CREATE INDEX idx_stock_takes_status ON public.stock_takes(org_id, status);
CREATE INDEX idx_stock_take_items_take ON public.stock_take_items(stock_take_id);

ALTER TABLE public.stock_takes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_take_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY stock_take_tenant ON public.stock_takes
  FOR ALL
  USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

CREATE POLICY stock_take_item_tenant ON public.stock_take_items
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.stock_takes st
      WHERE st.id = stock_take_id AND st.org_id = public.get_tenant_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.stock_takes st
      WHERE st.id = stock_take_id AND st.org_id = public.get_tenant_id()
    )
  );

DROP TRIGGER IF EXISTS audit_log_trigger ON public.stock_takes;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.stock_takes
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

-- ─── RPC: start_stock_take ─────────────────────────────────────────────────
-- Creates a draft stocktake and snapshots expected qty per inventory row
-- (optionally filtered by category).

CREATE OR REPLACE FUNCTION public.start_stock_take(
  p_branch_id uuid,
  p_category_id uuid DEFAULT NULL,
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
  v_take_id uuid;
  v_count int := 0;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  IF v_caller_org IS NULL THEN RAISE EXCEPTION 'Caller has no profile'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.branches WHERE id = p_branch_id AND org_id = v_caller_org
  ) THEN
    RAISE EXCEPTION 'Branch not found in your organisation';
  END IF;

  INSERT INTO public.stock_takes (
    org_id, branch_id, category_id, created_by, notes
  ) VALUES (
    v_caller_org, p_branch_id, p_category_id, v_caller, p_notes
  )
  RETURNING id INTO v_take_id;

  -- Snapshot expected qty from current inventory.
  INSERT INTO public.stock_take_items (
    stock_take_id, product_id, variant_id, expected_qty
  )
  SELECT v_take_id, i.product_id, i.variant_id, i.quantity
  FROM public.inventory i
  JOIN public.products p ON p.id = i.product_id
  WHERE i.branch_id = p_branch_id
    AND p.org_id = v_caller_org
    AND p.is_active = true
    AND (p_category_id IS NULL OR p.category_id = p_category_id);

  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'stock_take_id', v_take_id,
    'lines_seeded', v_count
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.start_stock_take(uuid, uuid, text) TO authenticated;

-- ─── RPC: submit_stock_take — post net adjustments and lock ────────────────

CREATE OR REPLACE FUNCTION public.submit_stock_take(p_stock_take_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_take record;
  v_item record;
  v_diff numeric;
  v_inv_id uuid;
  v_lines_posted int := 0;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  SELECT * INTO v_take FROM public.stock_takes WHERE id = p_stock_take_id;
  IF v_take.id IS NULL THEN RAISE EXCEPTION 'Stock take not found'; END IF;
  IF v_take.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;
  IF v_take.status <> 'draft' THEN
    RAISE EXCEPTION 'Stock take is not in draft state';
  END IF;

  FOR v_item IN
    SELECT * FROM public.stock_take_items
    WHERE stock_take_id = p_stock_take_id
      AND is_counted = true
      AND counted_qty IS NOT NULL
  LOOP
    v_diff := v_item.counted_qty - v_item.expected_qty;
    IF v_diff = 0 THEN CONTINUE; END IF;

    -- Upsert inventory then post a count_correction adjustment for the diff.
    SELECT id INTO v_inv_id
    FROM public.inventory
    WHERE branch_id = v_take.branch_id
      AND product_id = v_item.product_id
      AND variant_id IS NOT DISTINCT FROM v_item.variant_id;

    IF v_inv_id IS NOT NULL THEN
      UPDATE public.inventory
      SET quantity = v_item.counted_qty, updated_at = now()
      WHERE id = v_inv_id;
    ELSE
      INSERT INTO public.inventory (
        org_id, branch_id, product_id, variant_id, quantity
      ) VALUES (
        v_take.org_id, v_take.branch_id, v_item.product_id, v_item.variant_id,
        v_item.counted_qty
      );
    END IF;

    INSERT INTO public.stock_adjustments (
      org_id, branch_id, product_id, variant_id, adjusted_by,
      quantity_change, reason, notes
    ) VALUES (
      v_take.org_id, v_take.branch_id, v_item.product_id, v_item.variant_id,
      v_caller, v_diff, 'count_correction',
      format('Stocktake #%s', substring(p_stock_take_id::text, 1, 8))
    );

    v_lines_posted := v_lines_posted + 1;
  END LOOP;

  UPDATE public.stock_takes
  SET status = 'submitted',
      submitted_by = v_caller,
      submitted_at = now(),
      updated_at = now()
  WHERE id = p_stock_take_id;

  RETURN jsonb_build_object(
    'ok', true,
    'stock_take_id', p_stock_take_id,
    'adjustments_posted', v_lines_posted
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_stock_take(uuid) TO authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- 3. PRODUCTION / BOM
-- ───────────────────────────────────────────────────────────────────────────

CREATE TABLE public.production_recipes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  /** The product produced. Each product can have at most one active recipe. */
  product_id      uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id      uuid REFERENCES public.product_variants(id) ON DELETE CASCADE,
  /** How many units the recipe yields per produce-batch run. */
  yield_quantity  numeric(12, 4) NOT NULL DEFAULT 1 CHECK (yield_quantity > 0),
  is_active       boolean NOT NULL DEFAULT true,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, variant_id)
);

CREATE TABLE public.production_recipe_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id       uuid NOT NULL REFERENCES public.production_recipes(id) ON DELETE CASCADE,
  /** Ingredient product (must be a different product than recipe.product_id). */
  product_id      uuid NOT NULL REFERENCES public.products(id),
  variant_id      uuid REFERENCES public.product_variants(id),
  quantity        numeric(12, 4) NOT NULL CHECK (quantity > 0),
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipe_id, product_id, variant_id)
);

CREATE TABLE public.production_batches (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES public.branches(id),
  recipe_id       uuid NOT NULL REFERENCES public.production_recipes(id),
  /** How many *yield-multiples* were produced. Final output qty = yield * batches. */
  batches         numeric(12, 4) NOT NULL DEFAULT 1 CHECK (batches > 0),
  output_quantity numeric(12, 4) NOT NULL,
  produced_by     uuid NOT NULL REFERENCES public.profiles(id),
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_recipes_org ON public.production_recipes(org_id);
CREATE INDEX idx_recipes_product ON public.production_recipes(product_id);
CREATE INDEX idx_recipe_items_recipe ON public.production_recipe_items(recipe_id);
CREATE INDEX idx_batches_org ON public.production_batches(org_id, created_at DESC);
CREATE INDEX idx_batches_branch ON public.production_batches(branch_id);

ALTER TABLE public.production_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_recipe_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_batches ENABLE ROW LEVEL SECURITY;

CREATE POLICY recipe_tenant ON public.production_recipes
  FOR ALL
  USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

CREATE POLICY recipe_item_tenant ON public.production_recipe_items
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.production_recipes r
      WHERE r.id = recipe_id AND r.org_id = public.get_tenant_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.production_recipes r
      WHERE r.id = recipe_id AND r.org_id = public.get_tenant_id()
    )
  );

CREATE POLICY batch_tenant ON public.production_batches
  FOR ALL
  USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

DROP TRIGGER IF EXISTS audit_log_trigger ON public.production_recipes;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.production_recipes
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

DROP TRIGGER IF EXISTS audit_log_trigger ON public.production_batches;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.production_batches
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

-- ─── RPC: produce_batch — atomic deduct ingredients + increment output ────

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
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  IF p_batches IS NULL OR p_batches <= 0 THEN
    RAISE EXCEPTION 'p_batches must be > 0';
  END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  SELECT * INTO v_recipe FROM public.production_recipes WHERE id = p_recipe_id;
  IF v_recipe.id IS NULL THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  IF v_recipe.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;
  IF NOT v_recipe.is_active THEN RAISE EXCEPTION 'Recipe is inactive'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.branches WHERE id = p_branch_id AND org_id = v_caller_org
  ) THEN
    RAISE EXCEPTION 'Branch not found in your organisation';
  END IF;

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
      RAISE EXCEPTION 'Insufficient ingredient stock for product % (need %, have %)',
        v_ingredient.product_id, v_required, COALESCE(v_inv_qty, 0);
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
