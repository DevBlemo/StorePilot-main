-- ============================================================================
-- STOREPILOT — Invoice Management module
-- ─────────────────────────────────────────────────────────────────────────────
-- Adds first-class invoices on top of the existing orders/payments stack.
--
-- Conceptual relationship to orders
--   * orders/payments capture *POS sales* — money has changed hands at a till.
--   * invoices capture *billing intent* — issued to a customer, may or may
--     not be paid yet, can carry due dates, terms, line-by-line discounts,
--     partial payments, and quotation/estimate conversion.
--   * `source_order_id` lets a completed POS order be exported as an invoice
--     (one-click conversion). `parent_invoice_id` carries duplications and
--     quotation→invoice relationships.
--
-- Templates
--   The look-and-feel of generated PDFs/printouts is configured per-org via
--   organisations.settings.invoice_template — a JSONB with logo URL, brand
--   colours, footer notes, terms & conditions, and signature label/url.
--
-- Numbering
--   public.next_invoice_number() atomically reads + increments the org's
--   settings.invoice_next_number with a FOR UPDATE row lock. This keeps the
--   sequence gap-free even under concurrent inserts.
-- ============================================================================

-- ─── ENUMS ─────────────────────────────────────────────────────────────────

CREATE TYPE public.invoice_status AS ENUM (
  'draft',       -- being composed, not yet sent
  'quotation',   -- estimate / quote sent to customer for approval
  'sent',        -- finalised + delivered, awaiting payment
  'partial',     -- some payment received, balance > 0
  'paid',        -- balance == 0
  'overdue',     -- past due_date with balance > 0
  'cancelled'    -- voided
);

CREATE TYPE public.invoice_recurring_interval AS ENUM (
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'yearly'
);

-- ─── TABLES ────────────────────────────────────────────────────────────────

CREATE TABLE public.invoices (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id         uuid REFERENCES public.branches(id),
  customer_id       uuid REFERENCES public.customers(id) ON DELETE SET NULL,

  /** Human-readable identifier (e.g. INV-001023). UNIQUE per org. */
  invoice_number    text NOT NULL,

  status            public.invoice_status NOT NULL DEFAULT 'draft',
  /** When the invoice is "issued" (date on the document). */
  issue_date        date NOT NULL DEFAULT current_date,
  /** Optional payment due date. NULL = due immediately. */
  due_date          date,

  /** Snapshotted contact info — persisted so the invoice survives if the
      customer record is later edited or deleted. */
  customer_name     text,
  customer_email    text,
  customer_phone    text,
  customer_address  text,

  currency          text NOT NULL DEFAULT 'GHS',
  subtotal          numeric(12, 4) NOT NULL DEFAULT 0,
  /** Discount applied at the invoice level (in addition to per-line discounts). */
  discount_amount   numeric(12, 4) NOT NULL DEFAULT 0,
  tax_amount        numeric(12, 4) NOT NULL DEFAULT 0,
  total_amount      numeric(12, 4) NOT NULL DEFAULT 0,
  paid_amount       numeric(12, 4) NOT NULL DEFAULT 0,
  /** GENERATED — kept in sync by record_invoice_payment / triggers. */
  balance_amount    numeric(12, 4) GENERATED ALWAYS AS (
    GREATEST(0, total_amount - paid_amount)
  ) STORED,

  /** Free-form fields. */
  notes             text,
  /** Per-invoice terms override the org default if set. */
  terms             text,
  /** Per-invoice footer override. */
  footer            text,

  /** Source POS sale, if this invoice was generated from one. */
  source_order_id   uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  /** Parent invoice for duplicates / quotation→invoice conversions. */
  parent_invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,

  /** Recurring billing — present on the *template* invoice; spawned children
      reference their parent via parent_invoice_id. */
  is_recurring      boolean NOT NULL DEFAULT false,
  recurring_interval public.invoice_recurring_interval,
  /** UTC date of the next scheduled child invoice. NULL once the schedule ends. */
  next_run_at       timestamptz,

  created_by        uuid REFERENCES public.profiles(id),
  sent_at           timestamptz,
  viewed_at         timestamptz,
  cancelled_at      timestamptz,
  cancelled_by      uuid REFERENCES public.profiles(id),

  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT invoices_number_unique UNIQUE (org_id, invoice_number),
  CONSTRAINT invoices_amounts_nonneg CHECK (
    subtotal >= 0 AND discount_amount >= 0 AND tax_amount >= 0 AND
    total_amount >= 0 AND paid_amount >= 0
  )
);

CREATE INDEX idx_invoices_org_created ON public.invoices(org_id, created_at DESC);
CREATE INDEX idx_invoices_org_status ON public.invoices(org_id, status);
CREATE INDEX idx_invoices_customer ON public.invoices(customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX idx_invoices_due ON public.invoices(org_id, due_date) WHERE due_date IS NOT NULL AND status NOT IN ('paid', 'cancelled');
CREATE INDEX idx_invoices_recurring
  ON public.invoices(next_run_at)
  WHERE is_recurring = true AND next_run_at IS NOT NULL;

CREATE TABLE public.invoice_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id      uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  product_id      uuid REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id      uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  /** Snapshot of the product name at the time of issue. */
  name            text NOT NULL,
  description     text,
  quantity        numeric(12, 4) NOT NULL CHECK (quantity > 0),
  unit_price      numeric(12, 4) NOT NULL DEFAULT 0,
  discount_amount numeric(12, 4) NOT NULL DEFAULT 0,
  tax_rate        numeric(5, 4) NOT NULL DEFAULT 0,
  tax_amount      numeric(12, 4) NOT NULL DEFAULT 0,
  total_amount    numeric(12, 4) NOT NULL DEFAULT 0,
  /** Order on the invoice (smaller = higher up). */
  position        integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoice_items_invoice ON public.invoice_items(invoice_id);

CREATE TABLE public.invoice_payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id      uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  amount          numeric(12, 4) NOT NULL CHECK (amount <> 0),
  method          public.payment_method NOT NULL DEFAULT 'cash',
  reference       text,
  paid_at         timestamptz NOT NULL DEFAULT now(),
  recorded_by     uuid REFERENCES public.profiles(id),
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoice_payments_invoice
  ON public.invoice_payments(invoice_id, paid_at DESC);
CREATE INDEX idx_invoice_payments_org
  ON public.invoice_payments(org_id, paid_at DESC);

-- ─── RLS ───────────────────────────────────────────────────────────────────

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY invoice_tenant ON public.invoices
  FOR ALL
  USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

CREATE POLICY invoice_item_tenant ON public.invoice_items
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_id AND i.org_id = public.get_tenant_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_id AND i.org_id = public.get_tenant_id()
    )
  );

CREATE POLICY invoice_payment_tenant ON public.invoice_payments
  FOR ALL
  USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

-- ─── AUDIT TRIGGERS ────────────────────────────────────────────────────────

DROP TRIGGER IF EXISTS audit_log_trigger ON public.invoices;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

DROP TRIGGER IF EXISTS audit_log_trigger ON public.invoice_payments;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

-- ─── updated_at maintenance ────────────────────────────────────────────────

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ─── RPCs ──────────────────────────────────────────────────────────────────

-- next_invoice_number(): atomically allocates and returns the next number,
-- formatted as "<prefix><pad>" e.g. "INV-001023". Pads to 6 digits to keep
-- numbers a stable width up to 1M invoices per org.
CREATE OR REPLACE FUNCTION public.next_invoice_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_settings jsonb;
  v_prefix text;
  v_next int;
  v_padded text;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  IF v_caller_org IS NULL THEN RAISE EXCEPTION 'Caller has no profile'; END IF;

  -- FOR UPDATE locks the org row so two parallel inserts can't observe the
  -- same v_next and produce duplicate invoice numbers.
  SELECT settings INTO v_settings
  FROM public.organisations
  WHERE id = v_caller_org
  FOR UPDATE;

  v_prefix := COALESCE(v_settings->>'invoice_prefix', 'INV-');
  v_next := COALESCE((v_settings->>'invoice_next_number')::int, 1);

  v_padded := lpad(v_next::text, 6, '0');

  UPDATE public.organisations
  SET settings = jsonb_set(
        COALESCE(settings, '{}'::jsonb),
        '{invoice_next_number}',
        to_jsonb(v_next + 1),
        true
      )
  WHERE id = v_caller_org;

  RETURN v_prefix || v_padded;
END;
$$;

GRANT EXECUTE ON FUNCTION public.next_invoice_number() TO authenticated;

-- record_invoice_payment(): atomic check + write. Validates the payment
-- doesn't overpay the balance (rounding tolerance: 0.005 GH₵), inserts the
-- ledger row, and then re-snapshots paid_amount + status on the invoice.
-- Returns the new state so the UI can update without a follow-up fetch.
CREATE OR REPLACE FUNCTION public.record_invoice_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_method public.payment_method,
  p_reference text DEFAULT NULL,
  p_paid_at timestamptz DEFAULT NULL,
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
  v_inv record;
  v_new_paid numeric;
  v_new_status public.invoice_status;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  IF p_amount IS NULL OR p_amount = 0 THEN
    RAISE EXCEPTION 'Payment amount must be non-zero';
  END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;

  IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Invoice not found'; END IF;
  IF v_inv.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;
  IF v_inv.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot record payment on a cancelled invoice';
  END IF;
  IF v_inv.status = 'draft' THEN
    RAISE EXCEPTION 'Send the invoice before recording a payment';
  END IF;

  v_new_paid := v_inv.paid_amount + p_amount;

  -- Disallow overpayment past total + tolerance.
  IF p_amount > 0 AND v_new_paid > v_inv.total_amount + 0.005 THEN
    RAISE EXCEPTION
      'Payment of % exceeds outstanding balance %.',
      public.fmt_qty(p_amount),
      public.fmt_qty(GREATEST(0, v_inv.total_amount - v_inv.paid_amount));
  END IF;
  -- Disallow refund deeper than what's been paid.
  IF p_amount < 0 AND v_new_paid < -0.005 THEN
    RAISE EXCEPTION 'Refund of % exceeds the recorded paid total.',
      public.fmt_qty(ABS(p_amount));
  END IF;

  INSERT INTO public.invoice_payments (
    invoice_id, org_id, amount, method, reference, paid_at, recorded_by, notes
  ) VALUES (
    p_invoice_id,
    v_caller_org,
    p_amount,
    p_method,
    p_reference,
    COALESCE(p_paid_at, now()),
    v_caller,
    p_notes
  );

  -- Recompute status from the new running total.
  IF v_new_paid >= v_inv.total_amount - 0.005 THEN
    v_new_status := 'paid';
  ELSIF v_new_paid > 0 THEN
    v_new_status := 'partial';
  ELSE
    -- Falling back to "sent" — never to "draft" or "quotation".
    v_new_status := CASE
      WHEN v_inv.status IN ('paid', 'partial') THEN 'sent'
      ELSE v_inv.status
    END;
  END IF;

  -- If overdue but newly paid, clear the overdue flag.
  IF v_new_status <> 'paid' AND v_inv.due_date IS NOT NULL
     AND v_inv.due_date < current_date AND v_new_paid < v_inv.total_amount - 0.005 THEN
    v_new_status := 'overdue';
  END IF;

  UPDATE public.invoices
  SET paid_amount = v_new_paid,
      status = v_new_status,
      updated_at = now()
  WHERE id = p_invoice_id;

  RETURN jsonb_build_object(
    'invoice_id', p_invoice_id,
    'paid_amount', v_new_paid,
    'balance_amount', GREATEST(0, v_inv.total_amount - v_new_paid),
    'status', v_new_status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_invoice_payment(uuid, numeric, public.payment_method, text, timestamptz, text) TO authenticated;

-- mark_overdue_invoices(): batch utility for a daily cron / manual trigger.
-- Flips any non-paid invoice past its due_date to status='overdue'.
CREATE OR REPLACE FUNCTION public.mark_overdue_invoices()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.invoices
  SET status = 'overdue', updated_at = now()
  WHERE status IN ('sent', 'partial')
    AND due_date IS NOT NULL
    AND due_date < current_date
    AND balance_amount > 0;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.mark_overdue_invoices() TO authenticated;
