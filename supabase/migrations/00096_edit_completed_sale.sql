-- ============================================================================
-- 00096 — Owners can correct a completed sale
--
-- A cashier keys the wrong quantity, price, discount or payment. Cancelling and
-- re-ringing would move the sale to today and lose its place in the day it
-- happened, so an owner can correct it where it stands.
--
-- One function, one transaction: either the whole correction lands (lines,
-- totals, payments, what the customer owes, stock, the activity record) or
-- none of it does. A half-applied edit would be worse than the original typo.
--
-- WHO     Owners only. Judged on the signed-in account AND any cashier punched
--         in on the device, the same rule as 00091, so an owner's tablet being
--         run by a cashier can't edit sales.
--
-- REFUSED Anything but a completed sale. A sale with a refund (the refund was
--         worked out from the old lines). A sale with a live invoice (a
--         document already issued to the customer would disagree with it).
--
-- PROFIT  Reports read the lines and payments directly, and key off the sale's
--         own date, so the correction lands in the period the sale happened.
--         Each line keeps the unit_cost it was sold at: a corrected quantity
--         is costed at what the goods cost then, not today.
--
-- STOCK   Moves by the difference only, in base units, and only for lines that
--         actually moved stock when sold (they have a "Sale - Order" movement).
--         Imported history and untracked products never did, so correcting
--         them must not touch today's count. Recorded with reason 'other',
--         which the profit report ignores: cost of goods already follows the
--         line, and a 'return' here would credit it twice.
--
-- MONEY   This corrects records. It does not send or take money, and a shift
--         that was closed keeps the figures it was counted with.
--
-- TRAIL   One readable 'sale_edited' row (who, when, why, each change, before
--         and after). The existing row triggers also log every table touched.
--         audit_logs is append-only (00093), so neither can be altered later.
--
-- Loyalty is switched off for every business (lib/loyalty/status.ts), so points
-- aren't adjusted here, the same as earning and reversing at the till.
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'balance_due'
  ) THEN
    RAISE EXCEPTION 'Apply migration 00094_order_balances.sql first: this one needs orders.balance_due.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.edit_completed_sale(
  p_order_id       uuid,
  /** [{ id, quantity, unit_price, discount_amount, remove? }]; lines left out stay as they are. */
  p_items          jsonb,
  /** Discount on the whole sale, on top of line discounts. NULL leaves it alone. */
  p_order_discount numeric,
  /** [{ id?, method, amount }]; no id adds a payment, amount 0 cancels one, left out stays. */
  p_payments       jsonb,
  p_reason         text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_active    uuid;
  v_is_owner  boolean;
  v_reason    text := trim(coalesce(p_reason, ''));
  v_order     public.orders;
  v_ref       text;
  v_item      public.order_items;
  v_pay       public.payments;
  v_j         jsonb;
  v_changes   jsonb := '[]'::jsonb;
  v_before    jsonb;
  v_after     jsonb;

  v_q         numeric;
  v_p         numeric;
  v_d         numeric;
  v_remove    boolean;
  v_old_net   numeric;
  v_new_net   numeric;
  v_rate      numeric;
  v_delta     numeric;
  v_shortfall numeric;
  v_inv       public.inventory;
  v_stock_moved boolean := false;

  v_lines_changed boolean := false;
  v_old_line_disc numeric;
  v_old_order_disc numeric;
  v_new_order_disc numeric;
  v_subtotal  numeric;
  v_line_disc numeric;
  v_tax       numeric;
  v_total     numeric;

  v_amount    numeric;
  v_method    public.payment_method;
  v_paid      numeric;
  v_balance   numeric;
  v_outstanding numeric;
  v_invoice   text;
  v_shift_closed boolean := false;
  v_closed_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You need to sign in again.';
  END IF;

  IF length(v_reason) < 3 THEN
    RAISE EXCEPTION 'Add a reason for changing this sale.';
  END IF;
  IF length(v_reason) > 300 THEN
    RAISE EXCEPTION 'Keep the reason under 300 characters.';
  END IF;

  -- Held to the end, so two corrections or a balance payment can't interleave.
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Sale not found.';
  END IF;

  SELECT s.active_cashier_id INTO v_active
    FROM public.pos_device_sessions s WHERE s.user_id = v_uid;

  SELECT bool_and(lower(p.role) = 'owner' AND p.org_id = v_order.org_id)
    INTO v_is_owner
    FROM public.profiles p
   WHERE p.id = v_uid OR (v_active IS NOT NULL AND p.id = v_active);

  IF NOT coalesce(v_is_owner, false) THEN
    RAISE EXCEPTION 'Only the business owner can change a completed sale.'
      USING ERRCODE = '42501';
  END IF;

  IF v_order.status <> 'completed' THEN
    RAISE EXCEPTION 'Only a completed sale can be changed.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payments
    WHERE order_id = p_order_id AND (status = 'refunded' OR amount < 0)
  ) THEN
    RAISE EXCEPTION 'This sale has a refund, so it can''t be changed. To correct it, cancel it and ring it up again.';
  END IF;

  SELECT invoice_number INTO v_invoice
    FROM public.invoices
   WHERE source_order_id = p_order_id AND status <> 'cancelled'
   LIMIT 1;
  IF v_invoice IS NOT NULL THEN
    RAISE EXCEPTION 'Invoice % was issued for this sale, so it can''t be changed. Cancel the invoice first.', v_invoice;
  END IF;

  v_ref := left(p_order_id::text, 8);

  -- ── Before ──
  SELECT
    jsonb_build_object(
      'subtotal', v_order.subtotal,
      'discount_amount', v_order.discount_amount,
      'tax_amount', v_order.tax_amount,
      'total_amount', v_order.total_amount,
      'balance_due', v_order.balance_due,
      'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                  'product', i.product_name, 'quantity', i.quantity, 'unit', i.unit_name,
                  'unit_price', i.unit_price, 'discount_amount', i.discount_amount,
                  'tax_amount', i.tax_amount, 'total_amount', i.total_amount) ORDER BY i.created_at, i.id), '[]'::jsonb)
                FROM public.order_items i WHERE i.order_id = p_order_id),
      'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                  'method', y.method, 'amount', y.amount, 'status', y.status) ORDER BY y.created_at, y.id), '[]'::jsonb)
                FROM public.payments y WHERE y.order_id = p_order_id)
    ) INTO v_before;

  SELECT coalesce(sum(discount_amount), 0) INTO v_old_line_disc
    FROM public.order_items WHERE order_id = p_order_id;
  v_old_order_disc := greatest(v_order.discount_amount - v_old_line_disc, 0);

  -- ── Lines ──
  FOR v_j IN SELECT * FROM jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) LOOP
    SELECT * INTO v_item FROM public.order_items
     WHERE id = (v_j->>'id')::uuid AND order_id = p_order_id FOR UPDATE;
    IF v_item.id IS NULL THEN
      RAISE EXCEPTION 'That item isn''t on this sale. Reload the page and try again.';
    END IF;

    v_remove := coalesce((v_j->>'remove')::boolean, false);
    v_q := CASE WHEN v_remove THEN 0 ELSE coalesce((v_j->>'quantity')::numeric, v_item.quantity) END;
    v_p := coalesce((v_j->>'unit_price')::numeric, v_item.unit_price);
    v_d := coalesce((v_j->>'discount_amount')::numeric, v_item.discount_amount);

    IF NOT v_remove THEN
      IF v_q <= 0 THEN
        RAISE EXCEPTION 'The quantity of "%" must be more than zero. To take it off the sale, remove the item.', v_item.product_name;
      END IF;
      IF v_p <= 0 THEN
        RAISE EXCEPTION 'The price of "%" must be more than zero.', v_item.product_name;
      END IF;
      IF v_d < 0 OR v_d > v_q * v_p THEN
        RAISE EXCEPTION 'The discount on "%" can''t be more than the line itself.', v_item.product_name;
      END IF;
    END IF;

    IF NOT v_remove AND v_q = v_item.quantity AND v_p = v_item.unit_price AND v_d = v_item.discount_amount THEN
      CONTINUE;
    END IF;
    v_lines_changed := true;

    -- Stock moves by the difference, and only if this line moved stock at all.
    -- Positive delta = more goods left the shelf than were recorded.
    v_delta := (v_q - v_item.quantity) * coalesce(v_item.unit_factor, 1);
    IF v_delta <> 0 AND EXISTS (
      SELECT 1 FROM public.stock_adjustments s
       WHERE s.org_id = v_order.org_id
         AND s.product_id = v_item.product_id
         AND s.variant_id IS NOT DISTINCT FROM v_item.variant_id
         AND s.notes = 'Sale - Order ' || v_ref
    ) THEN
      SELECT * INTO v_inv FROM public.inventory
       WHERE branch_id = v_order.branch_id
         AND product_id = v_item.product_id
         AND variant_id IS NOT DISTINCT FROM v_item.variant_id
       FOR UPDATE;

      IF v_inv.id IS NOT NULL THEN
        -- Same as the till: book any units the records didn't have in first,
        -- so the count settles at zero rather than going negative. The note's
        -- wording is what keeps the profit report from calling it found stock.
        v_shortfall := greatest(0, v_delta - greatest(v_inv.quantity, 0));
        IF v_shortfall > 0 THEN
          INSERT INTO public.stock_adjustments
            (org_id, branch_id, product_id, variant_id, adjusted_by, quantity_change, reason, notes)
          VALUES
            (v_order.org_id, v_order.branch_id, v_item.product_id, v_item.variant_id, v_uid, v_shortfall,
             'count_correction', 'Recorded stock was short by ' || v_shortfall || ' when a sale was corrected');
        END IF;

        UPDATE public.inventory
           SET quantity = quantity + v_shortfall - v_delta
         WHERE id = v_inv.id;

        INSERT INTO public.stock_adjustments
          (org_id, branch_id, product_id, variant_id, adjusted_by, quantity_change, reason, notes,
           unit_code, unit_name, unit_factor)
        VALUES
          (v_order.org_id, v_order.branch_id, v_item.product_id, v_item.variant_id, v_uid, -v_delta, 'other',
           'Sale corrected - sale ' || upper(v_ref) || ': ' || replace(v_reason, 'Order ', 'order '),
           v_item.unit_code, v_item.unit_name, v_item.unit_factor);
        v_stock_moved := true;
      END IF;
    END IF;

    IF v_remove THEN
      DELETE FROM public.order_items WHERE id = v_item.id;
      v_changes := v_changes || jsonb_build_object(
        'item', v_item.product_name, 'field', 'removed',
        'from', v_item.quantity, 'to', 0);
      CONTINUE;
    END IF;

    -- Keep the line's tax rate: derived from what it was charged, because
    -- today's product rate may have changed since.
    v_old_net := v_item.quantity * v_item.unit_price - v_item.discount_amount;
    IF v_old_net > 0 THEN
      v_rate := v_item.tax_amount / v_old_net;
    ELSE
      SELECT coalesce(tax_rate, 0) INTO v_rate FROM public.products WHERE id = v_item.product_id;
    END IF;
    v_new_net := v_q * v_p - v_d;

    UPDATE public.order_items
       SET quantity = v_q,
           unit_price = v_p,
           discount_amount = v_d,
           tax_amount = round(v_new_net * coalesce(v_rate, 0), 4),
           total_amount = v_new_net,
           -- The note "price changed at the till from X to Y" would now be
           -- false. Kept under another key; the trail holds the rest.
           metadata = CASE
             WHEN (v_p <> v_item.unit_price OR v_d <> v_item.discount_amount)
                  AND metadata ? 'price_adjustment'
             THEN (metadata - 'price_adjustment')
                  || jsonb_build_object('price_adjustment_before_edit', metadata->'price_adjustment')
             ELSE metadata END
     WHERE id = v_item.id;

    IF v_q <> v_item.quantity THEN
      v_changes := v_changes || jsonb_build_object('item', v_item.product_name, 'field', 'quantity', 'from', v_item.quantity, 'to', v_q);
    END IF;
    IF v_p <> v_item.unit_price THEN
      v_changes := v_changes || jsonb_build_object('item', v_item.product_name, 'field', 'price', 'from', v_item.unit_price, 'to', v_p);
    END IF;
    IF v_d <> v_item.discount_amount THEN
      v_changes := v_changes || jsonb_build_object('item', v_item.product_name, 'field', 'discount', 'from', v_item.discount_amount, 'to', v_d);
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id = p_order_id) THEN
    RAISE EXCEPTION 'A sale needs at least one item. To undo the whole sale, cancel it.';
  END IF;

  -- ── Totals ──
  -- Only recomputed if something moved them, so correcting a payment can't
  -- shift a total by the rounding of a sale recorded long ago.
  v_new_order_disc := coalesce(p_order_discount, v_old_order_disc);
  IF v_new_order_disc < 0 THEN
    RAISE EXCEPTION 'The discount can''t be below zero.';
  END IF;

  v_total := v_order.total_amount;
  IF v_lines_changed OR round(v_new_order_disc, 2) <> round(v_old_order_disc, 2) THEN
    SELECT coalesce(sum(quantity * unit_price), 0),
           coalesce(sum(discount_amount), 0),
           coalesce(sum(tax_amount), 0)
      INTO v_subtotal, v_line_disc, v_tax
      FROM public.order_items WHERE order_id = p_order_id;

    IF v_new_order_disc > v_subtotal - v_line_disc THEN
      RAISE EXCEPTION 'The discount on the sale can''t be more than the sale itself.';
    END IF;

    v_total := greatest(0, round(v_subtotal - v_line_disc - v_new_order_disc + v_tax, 2));

    IF round(v_new_order_disc, 2) <> round(v_old_order_disc, 2) THEN
      v_changes := v_changes || jsonb_build_object('item', NULL, 'field', 'sale_discount', 'from', round(v_old_order_disc, 2), 'to', round(v_new_order_disc, 2));
    END IF;

    UPDATE public.orders
       SET subtotal = v_subtotal,
           discount_amount = v_line_disc + v_new_order_disc,
           tax_amount = v_tax,
           total_amount = v_total
     WHERE id = p_order_id;
  END IF;

  -- ── What the customer owes, before payments ──
  -- Read now because the payments trigger (00094) adjusts it row by row below,
  -- and its floor at zero could lose money on an intermediate step. The final
  -- figure is written once, from this starting point.
  IF v_order.customer_id IS NOT NULL THEN
    SELECT outstanding_balance INTO v_outstanding
      FROM public.customers WHERE id = v_order.customer_id FOR UPDATE;
  END IF;

  -- ── Payments ──
  FOR v_j IN SELECT * FROM jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) LOOP
    v_amount := round(coalesce((v_j->>'amount')::numeric, 0), 2);
    IF v_amount < 0 THEN
      RAISE EXCEPTION 'A payment can''t be below zero.';
    END IF;
    v_method := (v_j->>'method')::public.payment_method;

    IF v_j->>'id' IS NULL THEN
      IF v_amount = 0 THEN
        CONTINUE;
      END IF;
      INSERT INTO public.payments (order_id, org_id, method, amount, status, provider_data)
      VALUES (p_order_id, v_order.org_id, v_method, v_amount, 'completed',
              jsonb_build_object('added_in_edit', true, 'added_by', v_uid, 'reason', v_reason));
      v_changes := v_changes || jsonb_build_object('item', NULL, 'field', 'payment_added', 'method', v_method, 'from', 0, 'to', v_amount);
      CONTINUE;
    END IF;

    SELECT * INTO v_pay FROM public.payments
     WHERE id = (v_j->>'id')::uuid AND order_id = p_order_id FOR UPDATE;
    IF v_pay.id IS NULL OR v_pay.status <> 'completed' OR v_pay.amount <= 0 THEN
      RAISE EXCEPTION 'That payment can''t be changed. Reload the page and try again.';
    END IF;

    IF v_amount = 0 THEN
      -- Never deleted. 'failed' counts nowhere, as when a sale is cancelled.
      UPDATE public.payments
         SET status = 'failed',
             provider_data = provider_data || jsonb_build_object(
               'voided_at', now(), 'voided_by', v_uid, 'void_reason', v_reason)
       WHERE id = v_pay.id;
      v_changes := v_changes || jsonb_build_object('item', NULL, 'field', 'payment_removed', 'method', v_pay.method, 'from', v_pay.amount, 'to', 0);
      CONTINUE;
    END IF;

    IF v_amount = round(v_pay.amount, 2) AND v_method = v_pay.method THEN
      CONTINUE;
    END IF;

    UPDATE public.payments
       SET amount = v_amount,
           method = v_method,
           -- Cash handed over and change given described the old figure.
           provider_data = CASE WHEN v_amount <> round(v_pay.amount, 2)
                                THEN provider_data - 'tendered' - 'change_due'
                                ELSE provider_data END
     WHERE id = v_pay.id;

    IF v_amount <> round(v_pay.amount, 2) THEN
      v_changes := v_changes || jsonb_build_object('item', NULL, 'field', 'payment_amount', 'method', v_method, 'from', v_pay.amount, 'to', v_amount);
    END IF;
    IF v_method <> v_pay.method THEN
      v_changes := v_changes || jsonb_build_object('item', NULL, 'field', 'payment_method', 'from', v_pay.method, 'to', v_method);
    END IF;
  END LOOP;

  IF jsonb_array_length(v_changes) = 0 THEN
    RAISE EXCEPTION 'Nothing was changed.';
  END IF;

  -- ── Do the payments fit the sale? ──
  SELECT coalesce(sum(amount), 0) INTO v_paid
    FROM public.payments WHERE order_id = p_order_id AND status = 'completed';

  IF v_paid > v_total + 0.05 THEN
    RAISE EXCEPTION 'Payments add up to GH₵ % but the sale is now GH₵ %. Lower the payments to match.',
      to_char(v_paid, 'FM999,999,990.00'), to_char(v_total, 'FM999,999,990.00');
  END IF;

  v_balance := greatest(0, round(v_total - v_paid, 2));
  IF v_balance <= 0.05 THEN
    v_balance := 0;
  END IF;
  IF v_balance > 0 AND v_order.customer_id IS NULL THEN
    RAISE EXCEPTION 'Payments are GH₵ % short of the sale, and there''s no customer on it to owe the rest. Add the missing payment.',
      to_char(v_balance, 'FM999,999,990.00');
  END IF;

  UPDATE public.orders SET balance_due = v_balance WHERE id = p_order_id;
  IF v_order.customer_id IS NOT NULL THEN
    UPDATE public.customers
       SET outstanding_balance = greatest(0, v_outstanding + (v_balance - v_order.balance_due))
     WHERE id = v_order.customer_id;
  END IF;

  -- ── The sale's shift ──
  -- Same lookup as cancelling: that cashier's latest shift before the sale.
  IF v_order.cashier_id IS NOT NULL THEN
    SELECT closed_at INTO v_closed_at
      FROM public.shifts
     WHERE cashier_id = v_order.cashier_id AND opened_at <= v_order.created_at
     ORDER BY opened_at DESC LIMIT 1;
    v_shift_closed := v_closed_at IS NOT NULL;
  END IF;

  -- ── After, and the record ──
  SELECT
    jsonb_build_object(
      'reason', v_reason,
      'changes', v_changes,
      'shift_closed', v_shift_closed,
      'stock_moved', v_stock_moved,
      'subtotal', o.subtotal,
      'discount_amount', o.discount_amount,
      'tax_amount', o.tax_amount,
      'total_amount', o.total_amount,
      'balance_due', o.balance_due,
      'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                  'product', i.product_name, 'quantity', i.quantity, 'unit', i.unit_name,
                  'unit_price', i.unit_price, 'discount_amount', i.discount_amount,
                  'tax_amount', i.tax_amount, 'total_amount', i.total_amount) ORDER BY i.created_at, i.id), '[]'::jsonb)
                FROM public.order_items i WHERE i.order_id = p_order_id),
      'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                  'method', y.method, 'amount', y.amount, 'status', y.status) ORDER BY y.created_at, y.id), '[]'::jsonb)
                FROM public.payments y WHERE y.order_id = p_order_id)
    ) INTO v_after
    FROM public.orders o WHERE o.id = p_order_id;

  INSERT INTO public.audit_logs
    (org_id, branch_id, user_id, action, entity_type, entity_id, old_values, new_values)
  VALUES
    (v_order.org_id, v_order.branch_id, v_uid, 'sale_edited', 'orders', p_order_id, v_before, v_after);

  RETURN jsonb_build_object(
    'previous_total', v_order.total_amount,
    'total', v_total,
    'balance_due', v_balance,
    'shift_closed', v_shift_closed,
    'stock_moved', v_stock_moved
  );
END;
$$;

REVOKE ALL ON FUNCTION public.edit_completed_sale(uuid, jsonb, numeric, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_completed_sale(uuid, jsonb, numeric, jsonb, text) TO authenticated;

COMMENT ON FUNCTION public.edit_completed_sale(uuid, jsonb, numeric, jsonb, text) IS
  'Owner correction of a completed sale: lines, discounts, payments, stock difference, customer balance and the activity record, in one transaction.';
