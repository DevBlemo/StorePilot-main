-- ============================================================================
-- STOREPILOT — Multi-unit products (pharmacy packaging: Box → Packet)
-- ─────────────────────────────────────────────────────────────────────────────
-- A pharmacy buys Paracetamol in boxes of 4 packets, but sells either a whole
-- box or loose packets out of it. Both must draw down one shared stock figure.
--
-- THE INVARIANT THIS MIGRATION IS BUILT AROUND
-- ────────────────────────────────────────────
--   inventory.quantity — and every other stock number in the schema
--   (stock_adjustments.quantity_change, inventory_batches.quantity,
--   transfer_order_items.quantity, purchase_order_items.quantity,
--   stock_take_items.*) — is counted in the product's BASE unit, which is
--   exactly what products.unit has always meant.
--
-- The base unit is the SMALLEST unit the product is handled in. Larger
-- packaging is layered ON TOP as product_units rows carrying a factor > 1
-- ("one Box is 4 base units"). Nothing is re-based, nothing is rewritten,
-- and no existing row changes meaning: a product with no product_units rows
-- behaves in every code path exactly as it does today. That is what makes
-- this safe to ship against live tenants — the feature is additive at the
-- data level, not a remodelling of it.
--
-- Consequently:
--   products.unit        still names the base unit          (unchanged)
--   products.base_price  still prices ONE base unit         (unchanged)
--   products.cost_price  still costs ONE base unit          (unchanged)
--   inventory.quantity   still counts base units            (unchanged)
--
-- WHAT GETS ADDED
-- ───────────────
--   product_units            — the extra, larger sale/stock units per product.
--                              The base unit is deliberately NOT a row here:
--                              it stays authoritative on products, so the two
--                              can never drift apart.
--   order_items.unit_*       — which unit a line was actually sold in, plus a
--                              GENERATED base_quantity so the stock a sale
--                              consumed can never disagree with the sale.
--   stock_adjustments.unit_* — which unit a movement was entered in. Display
--                              metadata only: quantity_change stays in base
--                              units, so every existing RPC that writes it
--                              (ship_transfer, receive_transfer, submit_stock_take,
--                              produce_batch) remains correct untouched.
--
-- The one behavioural change to existing code is at the bottom: the two
-- platform-admin order RPCs restock base_quantity instead of quantity. They
-- are the only place in the schema that put stock back from an order line.
--
-- HISTORICAL ROWS
-- ───────────────
-- unit_factor defaults to 1 on both tables, so every pre-existing order line
-- and stock movement reads back as "sold/moved in the base unit" — which is
-- precisely what it was. base_quantity backfills to equal quantity. No
-- historical sale, receipt, report or stock figure changes value.
-- ============================================================================

-- ─── PRODUCT UNITS ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.product_units (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id               uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  product_id           uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,

  -- Display label ("Box") and a stable slug used by the app and stamped onto
  -- order lines ("box"). The slug is what survives on historical records if
  -- the label is later renamed.
  name                 text NOT NULL,
  code                 text NOT NULL,

  -- How many BASE units one of these contains. Strictly > 1: the base unit is
  -- not represented here, and a "larger" unit that isn't larger would make
  -- two rows mean the same thing.
  factor               numeric(16, 6) NOT NULL CHECK (factor > 1),

  -- Price for ONE of this unit. NULL means "derive it" — base_price * factor —
  -- which is the sane default (a box costs four packets' worth) and keeps a
  -- single price to maintain for shops that don't discount by the carton.
  price                numeric(12, 4) CHECK (price IS NULL OR price >= 0),

  -- Optional distinct identifiers: pharmacies scan the outer carton barcode,
  -- which differs from the strip barcode inside it.
  sku                  text,
  barcode              text,

  -- Show stock levels in this unit ("5 Boxes (20 Packets)"). At most one per
  -- product; none means levels read in the base unit as they do today.
  is_stock_unit        boolean NOT NULL DEFAULT false,
  -- Preselect this unit at the till. At most one per product.
  is_default_sale_unit boolean NOT NULL DEFAULT false,
  -- A unit can be stock-only (goods arrive by the box, never sold by it).
  is_sellable          boolean NOT NULL DEFAULT true,

  sort_order           integer NOT NULL DEFAULT 0,
  is_active            boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT product_units_code_unique UNIQUE (product_id, code),
  CONSTRAINT product_units_code_nonempty CHECK (length(trim(code)) > 0),
  CONSTRAINT product_units_name_nonempty CHECK (length(trim(name)) > 0)
);

COMMENT ON TABLE public.product_units IS
  'Larger packaging units stacked on a product''s base unit (products.unit). factor = base units contained in one of these. The base unit is NOT a row here — it stays on products so the two cannot drift. A product with no rows here is a plain single-unit product and behaves exactly as before.';

COMMENT ON COLUMN public.product_units.factor IS
  'Base units per one of this unit. 1 Box = 4 Packets, base = Packet, factor = 4.';
COMMENT ON COLUMN public.product_units.price IS
  'Price of one of this unit. NULL derives products.base_price * factor.';
COMMENT ON COLUMN public.product_units.is_stock_unit IS
  'Display stock levels in this unit. Storage is always in base units regardless.';

-- One stock unit and one default sale unit per product, enforced in the DB so
-- a partial write from any client can''t leave two rows fighting over it.
CREATE UNIQUE INDEX IF NOT EXISTS product_units_one_stock_unit
  ON public.product_units (product_id) WHERE is_stock_unit;
CREATE UNIQUE INDEX IF NOT EXISTS product_units_one_default_sale_unit
  ON public.product_units (product_id) WHERE is_default_sale_unit;

CREATE INDEX IF NOT EXISTS product_units_product_idx
  ON public.product_units (product_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS product_units_org_idx
  ON public.product_units (org_id);
-- Barcode lookup at the till: scanning a carton must find the Box unit.
CREATE INDEX IF NOT EXISTS product_units_barcode_idx
  ON public.product_units (org_id, barcode) WHERE barcode IS NOT NULL;

ALTER TABLE public.product_units ENABLE ROW LEVEL SECURITY;

-- Mirrors product_variants exactly — units are catalogue data with the same
-- blast radius, so they get the same tenant policy and the same platform-admin
-- read path rather than a bespoke one.
CREATE POLICY product_units_tenant ON public.product_units
  FOR ALL USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

CREATE POLICY product_units_platform_admin_read ON public.product_units
  FOR SELECT USING (public.is_platform_admin());

CREATE POLICY product_units_admin_session_read ON public.product_units
  FOR SELECT USING (public.has_active_support_session(org_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_units TO authenticated;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.product_units
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ─── ORDER ITEMS: which unit was sold, and what it cost the shelf ───────────

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS unit_code   text,
  ADD COLUMN IF NOT EXISTS unit_name   text,
  ADD COLUMN IF NOT EXISTS unit_factor numeric(16, 6) NOT NULL DEFAULT 1
    CHECK (unit_factor > 0);

-- base_quantity is GENERATED, not written by the app. Inventory is decremented
-- by this number, so letting any caller supply it — the POS, an offline replay,
-- a hand-entered sale, a CSV import — would be one forgotten field away from
-- silently wrong stock. Derived from the row itself, it cannot disagree with
-- the line it belongs to.
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS base_quantity numeric(16, 6)
    GENERATED ALWAYS AS (quantity * unit_factor) STORED;

COMMENT ON COLUMN public.order_items.unit_code IS
  'Slug of the product_units row this line was sold in. NULL = sold in the product base unit, which is what every line predating multi-unit support is.';
COMMENT ON COLUMN public.order_items.unit_factor IS
  'Base units per sold unit, captured at time of sale so the line stays readable even if the product''s unit setup changes afterwards.';
COMMENT ON COLUMN public.order_items.base_quantity IS
  'quantity * unit_factor — the stock this line consumed, in base units. Use this (never quantity) for inventory movement, COGS and units-sold reporting.';

-- unit_price stays the price of ONE SOLD unit, so unit_price * quantity is
-- still the line subtotal and no money arithmetic anywhere changes.

-- ─── STOCK ADJUSTMENTS: which unit the movement was entered in ──────────────

-- quantity_change deliberately stays in BASE units. Every existing writer —
-- ship_transfer, receive_transfer, cancel_transfer, submit_stock_take,
-- produce_batch, the checkout action, refunds — already writes base units and
-- every reader already sums them that way. These columns are presentation
-- only: they let history say "-12 (3 Boxes)" instead of a bare "-12".
ALTER TABLE public.stock_adjustments
  ADD COLUMN IF NOT EXISTS unit_code   text,
  ADD COLUMN IF NOT EXISTS unit_name   text,
  ADD COLUMN IF NOT EXISTS unit_factor numeric(16, 6) NOT NULL DEFAULT 1
    CHECK (unit_factor > 0);

COMMENT ON COLUMN public.stock_adjustments.unit_factor IS
  'Base units per entered unit. quantity_change remains in BASE units; divide by this to show the figure the user actually typed.';

-- ─── PLATFORM-ADMIN VOID / REFUND: restock in base units ────────────────────
--
-- The two SECURITY DEFINER order RPCs from 00052 put back order_items.quantity.
-- That was right when every quantity was a base unit; after this migration a
-- voided 2-Box sale would return 2 packets instead of 8 and quietly lose the
-- rest. They restock base_quantity instead — identical arithmetic for every
-- historical order, since unit_factor is 1 there.
--
-- Guarded on existence: 00052 is not applied in every environment, and a bare
-- CREATE OR REPLACE would otherwise conjure these functions into a database
-- that never had the rest of the admin order surface.
DO $do$
BEGIN
  IF to_regproc('public.admin_void_order') IS NOT NULL THEN
    EXECUTE $ddl$
      CREATE OR REPLACE FUNCTION public.admin_void_order(
        p_order_id uuid,
        p_reason text
      ) RETURNS public.orders
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $fn$
      DECLARE
        v_before public.orders;
        v_after public.orders;
        v_was_completed boolean;
        v_item RECORD;
        v_points_to_remove int;
      BEGIN
        IF NOT public.platform_admin_at_least('support') THEN
          RAISE EXCEPTION 'admin_void_order: requires support tier or higher'
            USING ERRCODE = 'insufficient_privilege';
        END IF;

        IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
          RAISE EXCEPTION 'admin_void_order: reason is required (min 5 chars)'
            USING ERRCODE = 'check_violation';
        END IF;

        SELECT * INTO v_before FROM public.orders WHERE id = p_order_id FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'admin_void_order: order % not found', p_order_id
            USING ERRCODE = 'no_data_found';
        END IF;

        IF NOT public.has_active_support_session(v_before.org_id) THEN
          RAISE EXCEPTION 'admin_void_order: requires an active support session for org %', v_before.org_id
            USING ERRCODE = 'insufficient_privilege';
        END IF;

        IF v_before.status IN ('voided', 'refunded') THEN
          RAISE EXCEPTION 'admin_void_order: order is already %', v_before.status
            USING ERRCODE = 'check_violation';
        END IF;

        v_was_completed := v_before.status = 'completed';

        UPDATE public.orders
        SET status = 'voided'
        WHERE id = p_order_id
        RETURNING * INTO v_after;

        IF v_was_completed THEN
          FOR v_item IN
            SELECT product_id, variant_id, base_quantity
            FROM public.order_items
            WHERE order_id = p_order_id
          LOOP
            UPDATE public.inventory
            SET quantity = quantity + v_item.base_quantity
            WHERE branch_id = v_before.branch_id
              AND product_id = v_item.product_id
              AND (
                (variant_id IS NULL AND v_item.variant_id IS NULL)
                OR variant_id = v_item.variant_id
              );
            -- No stock_adjustments insert from admin path — see 00052 header.
          END LOOP;

          IF v_before.customer_id IS NOT NULL THEN
            v_points_to_remove := floor(v_before.total_amount)::int;
            UPDATE public.customers
            SET loyalty_points = GREATEST(0, loyalty_points - v_points_to_remove)
            WHERE id = v_before.customer_id;
          END IF;
        END IF;

        PERFORM public.record_platform_audit(
          'order', p_order_id::text, 'void',
          v_after.org_id, v_after.branch_id,
          to_jsonb(v_before), to_jsonb(v_after), p_reason,
          jsonb_build_object('was_completed', v_was_completed)
        );

        RETURN v_after;
      END;
      $fn$;
    $ddl$;
  END IF;

  IF to_regproc('public.admin_refund_order') IS NOT NULL THEN
    EXECUTE $ddl$
      CREATE OR REPLACE FUNCTION public.admin_refund_order(
        p_order_id uuid,
        p_reason text,
        p_refund_method public.payment_method DEFAULT NULL
      ) RETURNS public.orders
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $fn$
      DECLARE
        v_before public.orders;
        v_after public.orders;
        v_item RECORD;
        v_refund_method public.payment_method;
        v_points_to_remove int;
      BEGIN
        IF NOT public.platform_admin_at_least('support') THEN
          RAISE EXCEPTION 'admin_refund_order: requires support tier or higher'
            USING ERRCODE = 'insufficient_privilege';
        END IF;

        IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
          RAISE EXCEPTION 'admin_refund_order: reason is required (min 5 chars)'
            USING ERRCODE = 'check_violation';
        END IF;

        SELECT * INTO v_before FROM public.orders WHERE id = p_order_id FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'admin_refund_order: order % not found', p_order_id
            USING ERRCODE = 'no_data_found';
        END IF;

        IF NOT public.has_active_support_session(v_before.org_id) THEN
          RAISE EXCEPTION 'admin_refund_order: requires an active support session for org %', v_before.org_id
            USING ERRCODE = 'insufficient_privilege';
        END IF;

        IF v_before.status <> 'completed' THEN
          RAISE EXCEPTION 'admin_refund_order: only completed orders can be refunded (current status: %)', v_before.status
            USING ERRCODE = 'check_violation';
        END IF;

        IF p_refund_method IS NOT NULL THEN
          v_refund_method := p_refund_method;
        ELSE
          SELECT method INTO v_refund_method
          FROM public.payments
          WHERE order_id = p_order_id
          ORDER BY created_at ASC
          LIMIT 1;
          IF v_refund_method IS NULL THEN
            v_refund_method := 'cash';
          END IF;
        END IF;

        INSERT INTO public.payments (
          order_id, org_id, method, amount, status, provider_ref, provider_data
        ) VALUES (
          p_order_id, v_before.org_id, v_refund_method,
          -v_before.total_amount,
          'refunded',
          NULL,
          jsonb_build_object(
            'refunded_by_admin', auth.uid(),
            'refunded_at', now(),
            'reason', p_reason,
            'source', 'platform_admin'
          )
        );

        FOR v_item IN
          SELECT product_id, variant_id, base_quantity
          FROM public.order_items
          WHERE order_id = p_order_id
        LOOP
          UPDATE public.inventory
          SET quantity = quantity + v_item.base_quantity
          WHERE branch_id = v_before.branch_id
            AND product_id = v_item.product_id
            AND (
              (variant_id IS NULL AND v_item.variant_id IS NULL)
              OR variant_id = v_item.variant_id
            );
        END LOOP;

        IF v_before.customer_id IS NOT NULL THEN
          v_points_to_remove := floor(v_before.total_amount)::int;
          UPDATE public.customers
          SET loyalty_points = GREATEST(0, loyalty_points - v_points_to_remove)
          WHERE id = v_before.customer_id;
        END IF;

        UPDATE public.orders
        SET status = 'refunded'
        WHERE id = p_order_id
        RETURNING * INTO v_after;

        PERFORM public.record_platform_audit(
          'order', p_order_id::text, 'refund',
          v_after.org_id, v_after.branch_id,
          to_jsonb(v_before), to_jsonb(v_after), p_reason,
          jsonb_build_object(
            'refund_method', v_refund_method,
            'amount_refunded', v_before.total_amount
          )
        );

        RETURN v_after;
      END;
      $fn$;
    $ddl$;
  END IF;
END
$do$;
