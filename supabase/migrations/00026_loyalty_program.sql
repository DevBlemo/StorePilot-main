-- ============================================================================
-- STOREPILOT — Loyalty Program ledger
-- ─────────────────────────────────────────────────────────────────────────────
-- The customers.loyalty_points column is a denormalised running balance — it
-- already exists and is mutated in src/lib/checkout/actions.ts and
-- src/lib/orders/actions.ts. This migration adds an immutable per-event
-- ledger so the running balance is always reproducible from history.
--
-- Earn rate (points per currency unit) and redeem rate (currency value of one
-- point) are configurable per-org through OrgSettings.loyalty.
-- ============================================================================

CREATE TYPE public.loyalty_event AS ENUM (
  'earn',     -- earned via a sale
  'redeem',   -- redeemed against a sale (negative balance impact)
  'reverse',  -- reversal of a prior earn (refund/cancel)
  'adjust'    -- manual admin adjustment (positive or negative)
);

CREATE TABLE public.loyalty_ledger (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  customer_id     uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  event           public.loyalty_event NOT NULL,
  /** Signed integer points delta. Earn = positive, redeem/reverse = negative. */
  points          integer NOT NULL,
  /** When derived from a sale, the order. */
  order_id        uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  /** Currency value moved (e.g. cash equivalent of redemption). */
  amount          numeric(12, 4),
  notes           text,
  created_by      uuid REFERENCES public.profiles(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_loyalty_ledger_org ON public.loyalty_ledger(org_id, created_at DESC);
CREATE INDEX idx_loyalty_ledger_customer ON public.loyalty_ledger(customer_id, created_at DESC);
CREATE INDEX idx_loyalty_ledger_order ON public.loyalty_ledger(order_id) WHERE order_id IS NOT NULL;

ALTER TABLE public.loyalty_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY loyalty_ledger_select ON public.loyalty_ledger
  FOR SELECT USING (org_id = public.get_tenant_id());

-- Inserts come from server actions and the checkout RPC; admins can adjust
-- via a dedicated action that ultimately calls insert. Direct UPDATE/DELETE
-- is locked down to admins to keep the audit trail intact.
CREATE POLICY loyalty_ledger_insert ON public.loyalty_ledger
  FOR INSERT WITH CHECK (org_id = public.get_tenant_id());

CREATE POLICY loyalty_ledger_admin_update ON public.loyalty_ledger
  FOR UPDATE USING (org_id = public.get_tenant_id() AND public.is_org_admin());

CREATE POLICY loyalty_ledger_admin_delete ON public.loyalty_ledger
  FOR DELETE USING (org_id = public.get_tenant_id() AND public.is_org_admin());

DROP TRIGGER IF EXISTS audit_log_trigger ON public.loyalty_ledger;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.loyalty_ledger
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

-- ─── RPC: redeem_loyalty_points ────────────────────────────────────────────
-- Atomic check-and-debit. Used at POS to apply a points-discount to an
-- in-progress cart. Server is the only authority — never trust the client's
-- balance.

CREATE OR REPLACE FUNCTION public.redeem_loyalty_points(
  p_customer_id uuid,
  p_points integer,
  p_order_id uuid DEFAULT NULL,
  p_amount numeric DEFAULT NULL,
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
  v_cust record;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_points IS NULL OR p_points <= 0 THEN
    RAISE EXCEPTION 'p_points must be > 0';
  END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  SELECT * INTO v_cust FROM public.customers WHERE id = p_customer_id;

  IF v_cust.id IS NULL THEN RAISE EXCEPTION 'Customer not found'; END IF;
  IF v_cust.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;

  IF v_cust.loyalty_points < p_points THEN
    RAISE EXCEPTION 'Insufficient points (have %, need %)', v_cust.loyalty_points, p_points;
  END IF;

  UPDATE public.customers
  SET loyalty_points = loyalty_points - p_points,
      updated_at = now()
  WHERE id = p_customer_id;

  INSERT INTO public.loyalty_ledger (
    org_id, customer_id, event, points, order_id, amount, notes, created_by
  ) VALUES (
    v_caller_org, p_customer_id, 'redeem', -p_points, p_order_id, p_amount,
    p_notes, v_caller
  );

  RETURN jsonb_build_object(
    'ok', true,
    'remaining_points', v_cust.loyalty_points - p_points
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.redeem_loyalty_points(uuid, integer, uuid, numeric, text) TO authenticated;

-- ─── RPC: adjust_loyalty_points — manual admin adjustment ─────────────────

CREATE OR REPLACE FUNCTION public.adjust_loyalty_points(
  p_customer_id uuid,
  p_delta integer,
  p_notes text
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
  v_cust record;
  v_new_balance integer;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_delta = 0 OR p_delta IS NULL THEN
    RAISE EXCEPTION 'p_delta must be non-zero';
  END IF;
  IF COALESCE(p_notes, '') = '' THEN
    RAISE EXCEPTION 'A reason note is required for manual loyalty adjustments';
  END IF;

  SELECT org_id, role INTO v_caller_org, v_caller_role
  FROM public.profiles WHERE id = v_caller;

  IF COALESCE(v_caller_role, '') NOT IN ('owner', 'admin', 'manager', 'super_admin') THEN
    RAISE EXCEPTION 'Only an org admin may adjust loyalty points manually';
  END IF;

  SELECT * INTO v_cust FROM public.customers WHERE id = p_customer_id;
  IF v_cust.id IS NULL THEN RAISE EXCEPTION 'Customer not found'; END IF;
  IF v_cust.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;

  v_new_balance := GREATEST(0, v_cust.loyalty_points + p_delta);

  UPDATE public.customers
  SET loyalty_points = v_new_balance,
      updated_at = now()
  WHERE id = p_customer_id;

  INSERT INTO public.loyalty_ledger (
    org_id, customer_id, event, points, notes, created_by
  ) VALUES (
    v_caller_org, p_customer_id, 'adjust', p_delta, p_notes, v_caller
  );

  RETURN jsonb_build_object('ok', true, 'new_balance', v_new_balance);
END;
$$;

GRANT EXECUTE ON FUNCTION public.adjust_loyalty_points(uuid, integer, text) TO authenticated;
