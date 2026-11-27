-- ============================================================================
-- STOREPILOT — Admin-initiated order operations (void / refund / note)
-- ─────────────────────────────────────────────────────────────────────────────
-- Final entity in the "platform admin can edit tenant data" series. POS
-- orders are append-only by design for audit + tax compliance, so the
-- admin surface intentionally exposes only three operations:
--
--   * admin_void_order      — reverse a non-completed or completed order;
--                             restores inventory, reverses loyalty, flips
--                             status to 'voided'.
--   * admin_refund_order    — full refund only (partial refunds stay
--                             tenant-side via refundOrder). Records a
--                             negative payment row, restores stock,
--                             reverses loyalty, flips status to 'refunded'.
--   * admin_add_order_note  — purely audit-side; writes the note as a
--                             `record_platform_audit` entry with
--                             action='note'. The tenant sees it in their
--                             audit timeline. No new column needed.
--
-- All three: support tier + active support session for the order's org,
-- and a reason ≥ 5 chars.
-- ============================================================================

-- ─── 1. stock_adjustments.adjusted_by must allow NULL for admin paths ──────
-- Admin users are NOT in public.profiles (they live in platform_admins +
-- auth.users only). Reversing inventory from an admin path therefore
-- can't fill adjusted_by with the admin's id. Options were:
--   (a) Drop the NOT NULL and skip inserting stock_adjustments from
--       admin paths — the platform_audit row carries the reversal context.
--   (b) Use a sentinel "system" profile.
-- We pick (a) because it's the cleanest separation: tenant operations
-- show in stock_adjustments; admin operations show in platform_audit.
-- This migration only adjusts the schema; admin RPCs below skip writing
-- to stock_adjustments entirely.
--
-- (Tenant-side cancelOrder / refundOrder keep passing adjusted_by — no
--  behavior change for them.)

ALTER TABLE public.stock_adjustments
  ALTER COLUMN adjusted_by DROP NOT NULL;

-- ─── 2. admin_void_order ───────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_void_order(
  p_order_id uuid,
  p_reason text
) RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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

  -- Inventory + loyalty reversal only if the order was completed (stock
  -- had been decremented at sale time; draft / confirmed orders never
  -- decremented).
  IF v_was_completed THEN
    FOR v_item IN
      SELECT product_id, variant_id, quantity
      FROM public.order_items
      WHERE order_id = p_order_id
    LOOP
      UPDATE public.inventory
      SET quantity = quantity + v_item.quantity
      WHERE branch_id = v_before.branch_id
        AND product_id = v_item.product_id
        AND (
          (variant_id IS NULL AND v_item.variant_id IS NULL)
          OR variant_id = v_item.variant_id
        );
      -- No stock_adjustments insert from admin path — see migration header.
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
$$;

GRANT EXECUTE ON FUNCTION public.admin_void_order(uuid, text) TO authenticated;

-- ─── 3. admin_refund_order (full refund only) ──────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_refund_order(
  p_order_id uuid,
  p_reason text,
  p_refund_method public.payment_method DEFAULT NULL
) RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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

  -- Default refund method = the order's first payment method, then cash.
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

  -- 1. Refund payment row (negative amount, status='refunded').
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

  -- 2. Restore stock for all items.
  FOR v_item IN
    SELECT product_id, variant_id, quantity
    FROM public.order_items
    WHERE order_id = p_order_id
  LOOP
    UPDATE public.inventory
    SET quantity = quantity + v_item.quantity
    WHERE branch_id = v_before.branch_id
      AND product_id = v_item.product_id
      AND (
        (variant_id IS NULL AND v_item.variant_id IS NULL)
        OR variant_id = v_item.variant_id
      );
  END LOOP;

  -- 3. Reverse loyalty — same heuristic as tenant code: floor(total).
  IF v_before.customer_id IS NOT NULL THEN
    v_points_to_remove := floor(v_before.total_amount)::int;
    UPDATE public.customers
    SET loyalty_points = GREATEST(0, loyalty_points - v_points_to_remove)
    WHERE id = v_before.customer_id;
  END IF;

  -- 4. Flip order status.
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
$$;

GRANT EXECUTE ON FUNCTION public.admin_refund_order(uuid, text, public.payment_method) TO authenticated;

-- ─── 4. admin_add_order_note ───────────────────────────────────────────────
-- Audit-only. The note becomes a row in platform_audit visible to both
-- the tenant and the admin team. No new column on `orders` because the
-- existing `orders.notes` is tenant-editable; admin notes belong in the
-- immutable audit log.

CREATE OR REPLACE FUNCTION public.admin_add_order_note(
  p_order_id uuid,
  p_note text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders;
  v_audit_id uuid;
BEGIN
  IF NOT public.platform_admin_at_least('support') THEN
    RAISE EXCEPTION 'admin_add_order_note: requires support tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_note IS NULL OR length(trim(p_note)) < 3 THEN
    RAISE EXCEPTION 'admin_add_order_note: note is required (min 3 chars)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_add_order_note: order % not found', p_order_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(v_order.org_id) THEN
    RAISE EXCEPTION 'admin_add_order_note: requires an active support session for org %', v_order.org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_audit_id := public.record_platform_audit(
    'order', p_order_id::text, 'note',
    v_order.org_id, v_order.branch_id,
    NULL, NULL, trim(p_note)
  );

  RETURN v_audit_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_add_order_note(uuid, text) TO authenticated;
