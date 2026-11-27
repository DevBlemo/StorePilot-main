-- ============================================================================
-- STOREPILOT — Cash Management foundation
-- ─────────────────────────────────────────────────────────────────────────────
-- Tracks cash drawer movements outside of sales:
--   * pay_in   — cash added to drawer mid-shift (e.g. extra float)
--   * pay_out  — cash removed for non-sale reasons (supplier paid in cash)
--   * drop     — cash deposited to safe / bank (drawer skim)
--   * refund   — cash returned to a customer (mirrors a refund payment)
--
-- Sales cash and refund cash are the source of truth in `payments`; this
-- table only records *non-sale* movements. The shift's expected_cash is
-- computed by:
--     opening_cash + sum(sale_cash) - sum(refund_cash)
--                  + sum(pay_in) - sum(pay_out) - sum(drop)
--
-- A new RPC public.close_shift_with_count(shift_id, counted_cash, notes)
-- finalises a shift atomically — recomputes expected_cash from movements +
-- payments, records counted_cash and variance, and stamps closed_at.
--
-- Permissions
--   * cashier_id of the open shift OR an org admin can read/write their own
--     shift's movements. RLS enforces tenant + admin gating.
--   * Audit trigger fires on every row change.
-- ============================================================================

-- ─── 1. cash_movement_type enum ─────────────────────────────────────────────

CREATE TYPE public.cash_movement_type AS ENUM (
  'pay_in',
  'pay_out',
  'drop',
  'refund'
);

-- ─── 2. cash_movements table ───────────────────────────────────────────────

CREATE TABLE public.cash_movements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES public.branches(id),
  shift_id        uuid NOT NULL REFERENCES public.shifts(id) ON DELETE CASCADE,
  type            public.cash_movement_type NOT NULL,
  amount          numeric(12, 4) NOT NULL CHECK (amount > 0),
  reason          text NOT NULL,
  notes           text,
  recorded_by     uuid NOT NULL REFERENCES public.profiles(id),
  /** Set when this movement is the cash-side of an order refund. */
  order_id        uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_cash_movements_shift ON public.cash_movements(shift_id);
CREATE INDEX idx_cash_movements_org ON public.cash_movements(org_id, created_at DESC);

COMMENT ON TABLE public.cash_movements IS
  'Non-sale cash drawer activity (pay-ins, pay-outs, drops, cash refunds). Sales are tracked in payments.';

ALTER TABLE public.cash_movements ENABLE ROW LEVEL SECURITY;

-- Tenant gate. Cashiers can only mutate movements on their *own* open shift;
-- admins can mutate any shift in the org.
CREATE POLICY cash_movement_select ON public.cash_movements
  FOR SELECT
  USING (org_id = public.get_tenant_id());

CREATE POLICY cash_movement_insert ON public.cash_movements
  FOR INSERT
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND (
      public.is_org_admin()
      OR EXISTS (
        SELECT 1 FROM public.shifts s
        WHERE s.id = shift_id
          AND s.org_id = public.get_tenant_id()
          AND s.cashier_id = auth.uid()
          AND s.closed_at IS NULL
      )
    )
  );

CREATE POLICY cash_movement_update ON public.cash_movements
  FOR UPDATE
  USING (
    org_id = public.get_tenant_id()
    AND public.is_org_admin()
  );

CREATE POLICY cash_movement_delete ON public.cash_movements
  FOR DELETE
  USING (
    org_id = public.get_tenant_id()
    AND public.is_org_admin()
  );

-- ─── 3. Attach audit trigger ───────────────────────────────────────────────

DROP TRIGGER IF EXISTS audit_log_trigger ON public.cash_movements;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.cash_movements
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

-- ─── 4. RPC: open_shift_with_float ─────────────────────────────────────────
-- Idempotent open — if there's already an open shift for the cashier, returns
-- it. Otherwise creates one with the supplied opening_cash float.

CREATE OR REPLACE FUNCTION public.open_shift_with_float(
  p_cashier_id uuid,
  p_opening_cash numeric DEFAULT 0,
  p_branch_id uuid DEFAULT NULL,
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
  v_cashier_org uuid;
  v_cashier_branch uuid;
  v_use_branch uuid;
  v_existing uuid;
  v_new_id uuid;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  IF p_opening_cash IS NULL OR p_opening_cash < 0 THEN
    RAISE EXCEPTION 'opening_cash must be >= 0';
  END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  IF v_caller_org IS NULL THEN RAISE EXCEPTION 'Caller has no profile'; END IF;

  SELECT org_id, branch_id INTO v_cashier_org, v_cashier_branch
  FROM public.profiles WHERE id = p_cashier_id;
  IF v_cashier_org IS NULL THEN RAISE EXCEPTION 'Cashier not found'; END IF;
  IF v_cashier_org <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;

  v_use_branch := COALESCE(p_branch_id, v_cashier_branch);
  IF v_use_branch IS NULL THEN
    RAISE EXCEPTION 'No branch context for shift';
  END IF;

  -- Already open?
  SELECT id INTO v_existing
  FROM public.shifts
  WHERE cashier_id = p_cashier_id
    AND closed_at IS NULL
  ORDER BY opened_at DESC
  LIMIT 1;

  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('shift_id', v_existing, 'reused', true);
  END IF;

  INSERT INTO public.shifts (
    org_id, branch_id, cashier_id, opened_at, opening_cash, notes
  ) VALUES (
    v_caller_org, v_use_branch, p_cashier_id, now(), p_opening_cash, p_notes
  )
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object('shift_id', v_new_id, 'reused', false);
END;
$$;

GRANT EXECUTE ON FUNCTION public.open_shift_with_float(uuid, numeric, uuid, text) TO authenticated;

-- ─── 5. RPC: close_shift_with_count ────────────────────────────────────────
-- Atomically computes expected_cash from sales, refunds, and movements,
-- stamps closing_cash + variance, and marks closed_at.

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

  -- Only the cashier on duty OR an org admin may close.
  IF v_shift.cashier_id <> v_caller
     AND COALESCE(v_caller_role, '') NOT IN ('owner', 'admin', 'manager', 'super_admin') THEN
    RAISE EXCEPTION 'Only the cashier on shift or an admin may close';
  END IF;

  -- Sale cash: completed payments with method=cash on orders during the shift
  SELECT COALESCE(SUM(p.amount), 0) INTO v_sales_cash
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.org_id = v_caller_org
    AND p.method = 'cash'
    AND p.status = 'completed'
    AND o.cashier_id = v_shift.cashier_id
    AND o.created_at >= v_shift.opened_at
    AND o.created_at < now();

  -- Refund cash already charged against the same shift's payments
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

  -- v_refunds_cash is already negative (refund payments are stored as
  -- negative amounts in payments.amount). Subtract abs(v_refunds_cash).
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

-- ─── 6. RPC: shift_summary — read live drawer state without closing ────────
-- Used by the close-shift dialog to preview expected cash before the cashier
-- counts the till.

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
    AND o.cashier_id = v_shift.cashier_id
    AND o.created_at >= v_shift.opened_at
    AND (v_shift.closed_at IS NULL OR o.created_at <= v_shift.closed_at);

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
    'refund_cash', ABS(v_refunds_cash) + v_cash_refunds,
    'pay_in', v_pay_in,
    'pay_out', v_pay_out,
    'drops', v_drops
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.shift_summary(uuid) TO authenticated;
