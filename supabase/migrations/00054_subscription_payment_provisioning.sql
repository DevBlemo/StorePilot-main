-- ============================================================================
-- STOREPILOT — Subscription Payment Provisioning
-- ─────────────────────────────────────────────────────────────────────────────
-- Wires customer payments into the existing plan/subscription system so a
-- successful gateway charge produces an active subscription on the correct
-- plan with the right billing window.
--
-- Two new objects:
--
--   payment_attempts
--     One row per checkout session. The Next.js checkout server action
--     inserts a row with status='initiated' and the reference handed back
--     by the gateway. The webhook handler updates it to 'succeeded' or
--     'failed'. The /checkout/verify polling page reads this row to know
--     when fulfillment is complete.
--
--   apply_paid_subscription(...)
--     Webhook fulfilment RPC. Called by the webhook handler with the
--     service role — auth.uid() is NULL in that context, so this RPC
--     deliberately does NOT do an org-admin check. Instead it is GRANTed
--     only to service_role (no authenticated grant) — the application
--     layer is responsible for never exposing it via the user session.
--     Idempotent on (org_id, provider_reference).
--
-- See also: src/lib/billing/gateway/* (provider adapters),
-- src/app/api/webhooks/payments/[provider]/route.ts (webhook entrypoint).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.plans(id) ON DELETE RESTRICT,
  initiated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  -- 'monthly' | 'yearly' — drives how the period end is computed at fulfilment.
  billing_cycle text NOT NULL CHECK (billing_cycle IN ('monthly', 'yearly')),
  -- Display currency + amount we asked the gateway to charge. Stored so the
  -- webhook can sanity-check the amount it confirms back to us.
  currency text NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  -- Provider name (e.g. 'harpoon') and the reference the gateway gave us
  -- when we initiated the charge. Unique per provider so duplicate webhook
  -- deliveries collapse to a single row update.
  provider text NOT NULL,
  provider_reference text NOT NULL,
  -- Lifecycle: initiated → succeeded / failed / abandoned.
  --   initiated: gateway session created, awaiting customer payment
  --   succeeded: webhook confirmed payment AND apply_paid_subscription ran
  --   failed:    gateway reported a hard failure
  --   abandoned: customer left checkout without completing (cleanup job)
  status text NOT NULL DEFAULT 'initiated'
    CHECK (status IN ('initiated', 'succeeded', 'failed', 'abandoned')),
  -- Free-form payload from the gateway (last webhook body, error reason, etc.)
  provider_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- When the gateway confirmed payment. NULL while pending.
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_reference)
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_org_status
  ON public.payment_attempts(org_id, status);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_created
  ON public.payment_attempts(created_at DESC);

COMMENT ON TABLE public.payment_attempts IS
  'One row per subscription checkout attempt. Insert at checkout init, update at webhook fulfilment. Used by the polling /checkout/verify page.';

DROP TRIGGER IF EXISTS trg_payment_attempts_updated_at ON public.payment_attempts;
CREATE TRIGGER trg_payment_attempts_updated_at
  BEFORE UPDATE ON public.payment_attempts
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;

-- Customers can read their own org's attempts (the /checkout/verify page).
DROP POLICY IF EXISTS payment_attempts_tenant_read ON public.payment_attempts;
CREATE POLICY payment_attempts_tenant_read ON public.payment_attempts
  FOR SELECT TO authenticated
  USING (
    org_id IN (SELECT org_id FROM public.profiles WHERE id = auth.uid())
    OR public.is_platform_admin()
  );

-- No INSERT/UPDATE/DELETE policy — writes go through the dedicated RPCs
-- (record_payment_attempt for tenants, apply_paid_subscription for the
-- webhook). Service role bypasses RLS regardless.

-- ─── PUBLIC PLAN READ ───────────────────────────────────────────────────────
-- The marketing pricing page is rendered for anonymous visitors. Plans and
-- their capability rows need to be readable without a session — but only
-- the public ones. Sort order, prices, and the capability matrix are all
-- safe to expose (they're what the public pricing page is meant to show).

DROP POLICY IF EXISTS plans_public_read ON public.plans;
CREATE POLICY plans_public_read ON public.plans
  FOR SELECT TO anon
  USING (is_active = true AND is_public = true);

DROP POLICY IF EXISTS plan_capabilities_public_read ON public.plan_capabilities;
CREATE POLICY plan_capabilities_public_read ON public.plan_capabilities
  FOR SELECT TO anon
  USING (
    EXISTS (
      SELECT 1 FROM public.plans
      WHERE plans.id = plan_capabilities.plan_id
        AND plans.is_active = true
        AND plans.is_public = true
    )
  );

DROP POLICY IF EXISTS capabilities_public_read ON public.capabilities;
CREATE POLICY capabilities_public_read ON public.capabilities
  FOR SELECT TO anon
  USING (is_active = true);

-- ─── TENANT-DRIVEN CHECKOUT INITIATION ──────────────────────────────────────
-- Inserts an initiated payment_attempts row for the caller's org. Returns
-- the new id so the checkout flow can hand it to the gateway as the
-- merchant-side reference.

CREATE OR REPLACE FUNCTION public.record_payment_attempt(
  p_plan_id uuid,
  p_billing_cycle text,
  p_currency text,
  p_amount_cents bigint,
  p_provider text,
  p_provider_reference text
) RETURNS public.payment_attempts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_org_id uuid;
  v_row public.payment_attempts;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'record_payment_attempt: not authenticated'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT org_id INTO v_org_id FROM public.profiles WHERE id = v_actor;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'record_payment_attempt: caller has no profile'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.is_org_admin(v_org_id) THEN
    RAISE EXCEPTION 'record_payment_attempt: requires org admin role'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.plans
    WHERE id = p_plan_id AND is_active AND is_public
  ) THEN
    RAISE EXCEPTION 'record_payment_attempt: plan % not found or not selectable', p_plan_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF p_billing_cycle NOT IN ('monthly', 'yearly') THEN
    RAISE EXCEPTION 'record_payment_attempt: invalid billing_cycle %', p_billing_cycle
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.payment_attempts (
    org_id, plan_id, initiated_by, billing_cycle,
    currency, amount_cents, provider, provider_reference, status
  ) VALUES (
    v_org_id, p_plan_id, v_actor, p_billing_cycle,
    p_currency, p_amount_cents, p_provider, p_provider_reference, 'initiated'
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_payment_attempt(uuid, text, text, bigint, text, text) TO authenticated;

-- ─── WEBHOOK FULFILMENT ─────────────────────────────────────────────────────
-- Called by the payment webhook (service-role only). Provisions or updates
-- the org's subscription to the paid plan, sets the billing window for the
-- paid cycle, marks the payment_attempt succeeded.
--
-- Idempotent: re-running with the same provider/provider_reference is a
-- no-op (returns the existing subscription). The webhook delivery can be
-- retried freely.

CREATE OR REPLACE FUNCTION public.apply_paid_subscription(
  p_provider text,
  p_provider_reference text,
  p_amount_cents bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_provider_payload jsonb DEFAULT '{}'::jsonb
) RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_attempt public.payment_attempts;
  v_before public.subscriptions;
  v_after public.subscriptions;
  v_anchor smallint;
  v_period_start timestamptz;
  v_period_end timestamptz;
BEGIN
  -- Locate the originating attempt. The webhook must hand us provider +
  -- provider_reference exactly as we recorded them in record_payment_attempt.
  SELECT * INTO v_attempt
  FROM public.payment_attempts
  WHERE provider = p_provider AND provider_reference = p_provider_reference
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'apply_paid_subscription: no payment_attempt for % %', p_provider, p_provider_reference
      USING ERRCODE = 'no_data_found';
  END IF;

  -- Idempotent — re-deliveries get the existing subscription, no double-charge effect.
  IF v_attempt.status = 'succeeded' THEN
    SELECT * INTO v_after FROM public.subscriptions WHERE org_id = v_attempt.org_id;
    RETURN v_after;
  END IF;

  -- Compute billing window. Anchor day = day-of-month the payment cleared,
  -- clipped to 28 so February doesn't drift.
  v_anchor := LEAST(28, GREATEST(1, EXTRACT(DAY FROM p_paid_at)::int))::smallint;
  v_period_start := p_paid_at;
  v_period_end := CASE v_attempt.billing_cycle
    WHEN 'yearly' THEN p_paid_at + interval '1 year'
    ELSE p_paid_at + interval '1 month'
  END;

  SELECT * INTO v_before FROM public.subscriptions WHERE org_id = v_attempt.org_id FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.subscriptions (
      org_id, plan_id, status,
      current_period_start, current_period_end,
      billing_anchor_day, metadata
    ) VALUES (
      v_attempt.org_id, v_attempt.plan_id, 'active',
      v_period_start, v_period_end,
      v_anchor,
      jsonb_build_object(
        'provider', p_provider,
        'provider_reference', p_provider_reference,
        'billing_cycle', v_attempt.billing_cycle,
        'last_payment_at', p_paid_at,
        'last_payment_cents', p_amount_cents
      )
    )
    RETURNING * INTO v_after;
  ELSE
    UPDATE public.subscriptions
    SET plan_id = v_attempt.plan_id,
        status = 'active',
        current_period_start = v_period_start,
        current_period_end = v_period_end,
        billing_anchor_day = v_anchor,
        cancel_at_period_end = false,
        canceled_at = NULL,
        grace_until = NULL,
        metadata = COALESCE(v_before.metadata, '{}'::jsonb) || jsonb_build_object(
          'provider', p_provider,
          'provider_reference', p_provider_reference,
          'billing_cycle', v_attempt.billing_cycle,
          'last_payment_at', p_paid_at,
          'last_payment_cents', p_amount_cents
        )
    WHERE id = v_before.id
    RETURNING * INTO v_after;
  END IF;

  UPDATE public.payment_attempts
  SET status = 'succeeded',
      paid_at = p_paid_at,
      provider_payload = p_provider_payload
  WHERE id = v_attempt.id;

  INSERT INTO public.billing_events (
    org_id, subscription_id, event_type,
    from_plan_id, to_plan_id, from_status, to_status,
    actor_id, payload
  ) VALUES (
    v_after.org_id, v_after.id,
    CASE WHEN v_before.id IS NULL THEN 'subscription_created' ELSE 'plan_changed' END,
    v_before.plan_id, v_after.plan_id, v_before.status, v_after.status,
    v_attempt.initiated_by,
    jsonb_build_object(
      'source', 'payment_webhook',
      'provider', p_provider,
      'provider_reference', p_provider_reference,
      'billing_cycle', v_attempt.billing_cycle,
      'amount_cents', p_amount_cents,
      'currency', p_currency
    )
  );

  PERFORM public.record_platform_audit(
    'subscription', v_after.id::text,
    CASE WHEN v_before.id IS NULL THEN 'create' ELSE 'update' END,
    v_after.org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after),
    'paid via ' || p_provider
  );

  RETURN v_after;
END;
$$;

-- Service-role only — webhook handler uses createServiceRoleClient(). No
-- authenticated grant: this RPC must never be reachable from a user session.
REVOKE ALL ON FUNCTION public.apply_paid_subscription(text, text, bigint, text, timestamptz, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_paid_subscription(text, text, bigint, text, timestamptz, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.apply_paid_subscription(text, text, bigint, text, timestamptz, jsonb) TO service_role;

-- ─── MARK FAILURE (webhook) ─────────────────────────────────────────────────
-- Mirror of the success path for failed/charged-back deliveries. Keeps the
-- attempt row honest so the verify page stops polling and shows an error.

CREATE OR REPLACE FUNCTION public.mark_payment_attempt_failed(
  p_provider text,
  p_provider_reference text,
  p_provider_payload jsonb DEFAULT '{}'::jsonb
) RETURNS public.payment_attempts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.payment_attempts;
BEGIN
  UPDATE public.payment_attempts
  SET status = 'failed',
      provider_payload = p_provider_payload
  WHERE provider = p_provider
    AND provider_reference = p_provider_reference
    AND status = 'initiated'
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_payment_attempt_failed(text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_payment_attempt_failed(text, text, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.mark_payment_attempt_failed(text, text, jsonb) TO service_role;
