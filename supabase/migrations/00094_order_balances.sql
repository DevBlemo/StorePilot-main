-- 00094_order_balances.sql
--
-- Part payments at the till: a sale can be completed with part of the money
-- still owed, and the rest collected later (cash, MoMo or any mix).
--
-- 1. orders.balance_due: what is still owed on a sale. Kept in step with the
--    payments table by a trigger, so every way a payment is written (the
--    till, a later balance payment, an offline replay) updates it the same
--    way. Only completed payments count; refunds (status 'refunded') never
--    create a balance.
--
--    The customer's outstanding_balance moves with it, so the customer
--    page and list show what they owe from the till. Voiding a sale that
--    still has a balance clears that debt.
--
--    Existing sales are left at 0. Before this migration every till sale had
--    to be paid in full, so any old gap is a rounding or legacy offline
--    artefact, not money a customer owes.
--
-- 2. Shift cash. A balance paid later is a payment row on an OLD order, so
--    the shift functions, which find cash by the order's time and cashier,
--    would miss it, or count it in the wrong shift. Balance payments carry
--    provider_data.kind = 'balance' and provider_data.collected_by (the
--    cashier who took the money). They now count in the shift of the
--    cashier who collected them, at the time they were collected.

-- ─── 1. balance_due ─────────────────────────────────────────────────────────

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS balance_due numeric(12, 4) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_orders_balance_due
  ON public.orders (org_id, created_at DESC)
  WHERE balance_due > 0;

CREATE OR REPLACE FUNCTION public.tg_order_balance_from_payments()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order uuid := COALESCE(NEW.order_id, OLD.order_id);
  v_balance numeric;
  v_old numeric;
  v_status public.order_status;
  v_customer uuid;
BEGIN
  SELECT balance_due, status, customer_id
    INTO v_old, v_status, v_customer
  FROM public.orders WHERE id = v_order;
  -- A voided or refunded sale owes nothing.
  IF v_status IS DISTINCT FROM 'completed' THEN
    RETURN NULL;
  END IF;

  SELECT GREATEST(
           0,
           ROUND(o.total_amount - COALESCE((
             SELECT SUM(p.amount)
             FROM public.payments p
             WHERE p.order_id = o.id AND p.status = 'completed'
           ), 0), 2)
         )
    INTO v_balance
  FROM public.orders o
  WHERE o.id = v_order;

  -- Only write when it changes: a sale paid in full stays at 0 and never
  -- touches the order row (or its audit trail).
  IF v_balance IS NULL OR v_balance = v_old THEN
    RETURN NULL;
  END IF;

  UPDATE public.orders SET balance_due = v_balance WHERE id = v_order;

  IF v_customer IS NOT NULL THEN
    UPDATE public.customers
    SET outstanding_balance = GREATEST(0, outstanding_balance + (v_balance - v_old))
    WHERE id = v_customer;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS order_balance_from_payments ON public.payments;
CREATE TRIGGER order_balance_from_payments
  AFTER INSERT OR UPDATE OF amount, status OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_order_balance_from_payments();

-- Voiding a sale with money still owing: the debt goes with it.
CREATE OR REPLACE FUNCTION public.tg_order_balance_on_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status <> 'completed' AND OLD.status = 'completed' AND OLD.balance_due > 0 THEN
    IF OLD.customer_id IS NOT NULL THEN
      UPDATE public.customers
      SET outstanding_balance = GREATEST(0, outstanding_balance - OLD.balance_due)
      WHERE id = OLD.customer_id;
    END IF;
    NEW.balance_due := 0;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS order_balance_on_status ON public.orders;
CREATE TRIGGER order_balance_on_status
  BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.tg_order_balance_on_status();

-- ─── 2. Shift cash ──────────────────────────────────────────────────────────
-- Same as 00023, with two changes, marked "00094":
--   * sale cash leaves out balance payments, and
--   * balance payments in cash count for the cashier who collected them,
--     inside the shift's own time window.

CREATE OR REPLACE FUNCTION public.close_shift_with_count(
  p_shift_id uuid,
  p_counted_cash numeric,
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
  v_caller_role text;
  v_shift record;
  v_sales_cash numeric := 0;
  v_balance_cash numeric := 0;
  v_refunds_cash numeric := 0;
  v_pay_in numeric := 0;
  v_pay_out numeric := 0;
  v_drops numeric := 0;
  v_cash_refunds numeric := 0;
  v_expected numeric;
  v_variance numeric;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id, role INTO v_caller_org, v_caller_role
  FROM public.profiles WHERE id = v_caller;
  IF v_caller_org IS NULL THEN RAISE EXCEPTION 'Caller has no profile'; END IF;

  IF p_counted_cash IS NULL OR p_counted_cash < 0 THEN
    RAISE EXCEPTION 'counted_cash must be >= 0';
  END IF;

  SELECT * INTO v_shift FROM public.shifts WHERE id = p_shift_id;
  IF v_shift.id IS NULL THEN RAISE EXCEPTION 'Shift not found'; END IF;
  IF v_shift.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;
  IF v_shift.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Shift already closed';
  END IF;

  IF v_shift.cashier_id <> v_caller
     AND COALESCE(v_caller_role, '') NOT IN ('owner', 'admin', 'manager', 'super_admin') THEN
    RAISE EXCEPTION 'Only the cashier on shift or an admin may close';
  END IF;

  SELECT COALESCE(SUM(p.amount), 0) INTO v_sales_cash
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.org_id = v_caller_org
    AND p.method = 'cash'
    AND p.status = 'completed'
    AND COALESCE(p.provider_data->>'kind', '') <> 'balance'   -- 00094
    AND o.cashier_id = v_shift.cashier_id
    AND o.created_at >= v_shift.opened_at
    AND o.created_at < now();

  -- 00094: balances collected in cash during this shift.
  SELECT COALESCE(SUM(p.amount), 0) INTO v_balance_cash
  FROM public.payments p
  WHERE p.org_id = v_caller_org
    AND p.method = 'cash'
    AND p.status = 'completed'
    AND p.provider_data->>'kind' = 'balance'
    AND p.provider_data->>'collected_by' = v_shift.cashier_id::text
    AND p.created_at >= v_shift.opened_at
    AND p.created_at < now();

  v_sales_cash := v_sales_cash + v_balance_cash;

  SELECT COALESCE(SUM(p.amount), 0) INTO v_refunds_cash
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.org_id = v_caller_org
    AND p.method = 'cash'
    AND p.status = 'refunded'
    AND o.cashier_id = v_shift.cashier_id
    AND p.created_at >= v_shift.opened_at;

  SELECT
    COALESCE(SUM(amount) FILTER (WHERE type = 'pay_in'), 0),
    COALESCE(SUM(amount) FILTER (WHERE type = 'pay_out'), 0),
    COALESCE(SUM(amount) FILTER (WHERE type = 'drop'), 0),
    COALESCE(SUM(amount) FILTER (WHERE type = 'refund'), 0)
    INTO v_pay_in, v_pay_out, v_drops, v_cash_refunds
  FROM public.cash_movements
  WHERE shift_id = p_shift_id;

  v_expected := v_shift.opening_cash
              + v_sales_cash
              - ABS(v_refunds_cash)
              + v_pay_in
              - v_pay_out
              - v_drops
              - v_cash_refunds;

  v_variance := p_counted_cash - v_expected;

  UPDATE public.shifts
  SET
    closed_at = now(),
    closing_cash = p_counted_cash,
    expected_cash = v_expected,
    variance = v_variance,
    notes = COALESCE(p_notes, notes)
  WHERE id = p_shift_id;

  RETURN jsonb_build_object(
    'shift_id', p_shift_id,
    'opening_cash', v_shift.opening_cash,
    'sales_cash', v_sales_cash,
    'balance_cash', v_balance_cash,
    'refund_cash', ABS(v_refunds_cash) + v_cash_refunds,
    'pay_in', v_pay_in,
    'pay_out', v_pay_out,
    'drops', v_drops,
    'expected_cash', v_expected,
    'counted_cash', p_counted_cash,
    'variance', v_variance
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.close_shift_with_count(uuid, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.shift_summary(p_shift_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_shift record;
  v_sales_cash numeric := 0;
  v_balance_cash numeric := 0;
  v_refunds_cash numeric := 0;
  v_pay_in numeric := 0;
  v_pay_out numeric := 0;
  v_drops numeric := 0;
  v_cash_refunds numeric := 0;
  v_order_count int := 0;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  IF v_caller_org IS NULL THEN RAISE EXCEPTION 'Caller has no profile'; END IF;

  SELECT * INTO v_shift FROM public.shifts WHERE id = p_shift_id;
  IF v_shift.id IS NULL THEN RAISE EXCEPTION 'Shift not found'; END IF;
  IF v_shift.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;

  SELECT COALESCE(SUM(p.amount), 0), COUNT(DISTINCT o.id)
    INTO v_sales_cash, v_order_count
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.org_id = v_caller_org
    AND p.method = 'cash'
    AND p.status = 'completed'
    AND COALESCE(p.provider_data->>'kind', '') <> 'balance'   -- 00094
    AND o.cashier_id = v_shift.cashier_id
    AND o.created_at >= v_shift.opened_at
    AND (v_shift.closed_at IS NULL OR o.created_at <= v_shift.closed_at);

  -- 00094: balances collected in cash during this shift.
  SELECT COALESCE(SUM(p.amount), 0) INTO v_balance_cash
  FROM public.payments p
  WHERE p.org_id = v_caller_org
    AND p.method = 'cash'
    AND p.status = 'completed'
    AND p.provider_data->>'kind' = 'balance'
    AND p.provider_data->>'collected_by' = v_shift.cashier_id::text
    AND p.created_at >= v_shift.opened_at
    AND (v_shift.closed_at IS NULL OR p.created_at <= v_shift.closed_at);

  v_sales_cash := v_sales_cash + v_balance_cash;

  SELECT COALESCE(SUM(p.amount), 0) INTO v_refunds_cash
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.org_id = v_caller_org
    AND p.method = 'cash'
    AND p.status = 'refunded'
    AND o.cashier_id = v_shift.cashier_id
    AND p.created_at >= v_shift.opened_at;

  SELECT
    COALESCE(SUM(amount) FILTER (WHERE type = 'pay_in'), 0),
    COALESCE(SUM(amount) FILTER (WHERE type = 'pay_out'), 0),
    COALESCE(SUM(amount) FILTER (WHERE type = 'drop'), 0),
    COALESCE(SUM(amount) FILTER (WHERE type = 'refund'), 0)
    INTO v_pay_in, v_pay_out, v_drops, v_cash_refunds
  FROM public.cash_movements
  WHERE shift_id = p_shift_id;

  RETURN jsonb_build_object(
    'shift_id', v_shift.id,
    'cashier_id', v_shift.cashier_id,
    'branch_id', v_shift.branch_id,
    'opened_at', v_shift.opened_at,
    'closed_at', v_shift.closed_at,
    'opening_cash', v_shift.opening_cash,
    'closing_cash', v_shift.closing_cash,
    'expected_cash', COALESCE(
      v_shift.expected_cash,
      v_shift.opening_cash + v_sales_cash - ABS(v_refunds_cash)
        + v_pay_in - v_pay_out - v_drops - v_cash_refunds
    ),
    'variance', v_shift.variance,
    'order_count', v_order_count,
    'sales_cash', v_sales_cash,
    'balance_cash', v_balance_cash,
    'refund_cash', ABS(v_refunds_cash) + v_cash_refunds,
    'pay_in', v_pay_in,
    'pay_out', v_pay_out,
    'drops', v_drops
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.shift_summary(uuid) TO authenticated;

-- ─── 3. Payment methods report ──────────────────────────────────────────────
-- Same as 00068, but money counts on the day it changed hands (the payment's
-- own time), not the day of the sale: a balance paid on Friday for Monday's
-- sale is Friday's MoMo. For a sale paid in full at the till the two times
-- are the same instant, so those figures don't move.
-- Adds 'owing': what customers still owe on part-paid sales right now.

CREATE OR REPLACE FUNCTION public.report_sales_by_payment(
  p_branch_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH pay AS (
    SELECT
      p.method::text AS method,
      COALESCE(sum(p.amount) FILTER (WHERE p.status = 'completed' AND p.amount > 0), 0) AS gross,
      count(*)       FILTER (WHERE p.status = 'completed' AND p.amount > 0)             AS transaction_count,
      abs(COALESCE(sum(p.amount) FILTER (WHERE p.status = 'refunded' AND p.amount < 0), 0)) AS refunded,
      count(*)       FILTER (WHERE p.status = 'refunded' AND p.amount < 0)              AS refund_count
    FROM public.payments p
    JOIN public.orders o ON o.id = p.order_id
    WHERE o.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND o.status IN ('completed', 'refunded')
      AND p.created_at >= p_from AND p.created_at < p_to
    GROUP BY p.method
  ),
  owing AS (
    SELECT COALESCE(sum(o.balance_due), 0) AS total, count(*) AS order_count
    FROM public.orders o
    WHERE o.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND o.status = 'completed'
      AND o.balance_due > 0
  )
  SELECT jsonb_build_object(
    'methods', COALESCE((
      SELECT jsonb_agg(to_jsonb(m) ORDER BY m.gross DESC)
      FROM (
        SELECT method,
               round(gross, 2)            AS gross,
               round(refunded, 2)         AS refunded,
               round(gross - refunded, 2) AS net,
               transaction_count,
               refund_count
        FROM pay
      ) m
    ), '[]'::jsonb),
    'totals', COALESCE((
      SELECT jsonb_build_object(
        'gross',             round(sum(gross), 2),
        'refunded',          round(sum(refunded), 2),
        'net',               round(sum(gross) - sum(refunded), 2),
        'transaction_count', sum(transaction_count),
        'refund_count',      sum(refund_count)
      ) FROM pay
    ), jsonb_build_object(
      'gross', 0, 'refunded', 0, 'net', 0,
      'transaction_count', 0, 'refund_count', 0
    )),
    'owing', (SELECT jsonb_build_object('total', round(total, 2), 'order_count', order_count) FROM owing)
  );
$$;

GRANT EXECUTE ON FUNCTION public.report_sales_by_payment(uuid, timestamptz, timestamptz) TO authenticated;
