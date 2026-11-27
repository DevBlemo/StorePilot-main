-- ============================================================================
-- STOREPILOT — Paid subscription lifecycle (HarpoonSMS pay-to-activate)
-- ─────────────────────────────────────────────────────────────────────────────
-- Turns the subscription system into a strict pay-to-activate model:
--
--   1. complete_signup() no longer provisions a free trial. New orgs land
--      with NO subscription row → the app treats them as "locked" until a
--      HarpoonSMS payment provisions an active subscription (via
--      apply_paid_subscription in migration 00054).
--
--   2. Grace window shortened 14 → 3 days. When a paid period lapses the
--      subscription goes past_due and stays *live* for exactly 3 days, then
--      lapses to expired (enforced both by effective_subscription_status at
--      read time AND by sweep_subscription_lifecycle() below).
--
--   3. sweep_subscription_lifecycle() — a service-role batch the daily cron
--      calls. Moves active→past_due(+3d grace), past_due(after grace)→expired,
--      and lapsed trialing/canceled→expired. Returns the orgs affected so the
--      cron can email them. Keeps the *stored* status honest and emits
--      billing_events; the resolver's effective status already handles the
--      in-between-runs case, so entitlements are never wrong even if the cron
--      is late.
--
--   4. record_subscription_reminder() — idempotent bookkeeping so the 7-day
--      expiry reminder email is sent at most once per billing period.
--
-- Depends on: 00054_subscription_payment_provisioning.sql (must be applied
-- first — it creates payment_attempts + apply_paid_subscription).
-- ============================================================================

-- ─── 1. PAY-TO-ACTIVATE: complete_signup drops the free-trial provisioning ───
-- Identical to the live function EXCEPT the trialing-subscription block at the
-- end is removed. New orgs get org + roles + branch + profile + categories,
-- but NO subscription — they must pay to unlock the POS.

CREATE OR REPLACE FUNCTION public.complete_signup(
  p_business_name text,
  p_industry industry_type,
  p_first_name text,
  p_last_name text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_user_email text;
  v_org_id uuid;
  v_branch_id uuid;
  v_slug text;
  v_slug_suffix integer := 0;
  v_final_slug text;
  v_categories text[];
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT email INTO v_user_email FROM auth.users WHERE id = v_user_id;
  IF v_user_email IS NULL THEN RAISE EXCEPTION 'User email not found'; END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user_id) THEN
    RAISE EXCEPTION 'Signup already completed for this user';
  END IF;

  v_slug := lower(regexp_replace(p_business_name, '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  IF length(v_slug) = 0 THEN v_slug := 'business'; END IF;

  v_final_slug := v_slug;
  WHILE EXISTS (SELECT 1 FROM public.organisations WHERE slug = v_final_slug) LOOP
    v_slug_suffix := v_slug_suffix + 1;
    v_final_slug := v_slug || '-' || v_slug_suffix::text;
  END LOOP;

  INSERT INTO public.organisations (name, slug, plan, industry, settings, features)
  VALUES (
    p_business_name,
    v_final_slug,
    'starter',
    p_industry,
    jsonb_build_object(
      'currency', 'GHS',
      'locale', 'en-GH',
      'timezone', 'Africa/Accra',
      'tax_label', 'VAT',
      'default_tax_rate', 0.15,
      'tax_inclusive_pricing', false,
      'receipt_header', '',
      'receipt_footer', 'Thank you for your purchase!',
      'invoice_prefix', 'INV',
      'invoice_next_number', 1,
      'low_stock_threshold', 10,
      'allow_negative_stock', false,
      'require_customer_for_credit', true,
      'cashier_max_discount_percent', 5,
      'refund_requires_manager_pin', true,
      'auto_print_receipt', true,
      'theme', jsonb_build_object(
        'primary_color', '#96ca2d',
        'accent_color', '#bdf271',
        'business_name_display', p_business_name
      ),
      'payment_methods_enabled', jsonb_build_array('cash', 'mobile_money')
    ),
    jsonb_build_object(
      'max_branches', 10,
      'max_users', 5,
      'max_products', 500
    )
  )
  RETURNING id INTO v_org_id;

  INSERT INTO public.custom_roles (org_id, name, color, is_built_in, sort_order, permissions)
  VALUES
    (v_org_id, 'Owner', 'bg-orange-500', true, 1,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_billing","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices","manage_invoices"]}'::jsonb),
    (v_org_id, 'Administrator', 'bg-purple-500', true, 2,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices","manage_invoices"]}'::jsonb),
    (v_org_id, 'Manager', 'bg-blue-500', true, 3,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_invoices"]}'::jsonb),
    (v_org_id, 'Cashier', 'bg-green-500', true, 4,
      '{"pos_enabled":true,"back_office_enabled":false,"pos":["accept_payments"],"back_office":[]}'::jsonb)
  ON CONFLICT (org_id, name) DO NOTHING;

  INSERT INTO public.branches (org_id, name, is_active)
  VALUES (v_org_id, 'Main Branch', true)
  RETURNING id INTO v_branch_id;

  INSERT INTO public.profiles (
    id, org_id, branch_id, first_name, last_name, email, role, is_active
  )
  VALUES (
    v_user_id, v_org_id, v_branch_id, p_first_name, p_last_name,
    v_user_email, 'Owner', true
  );

  CASE p_industry
    WHEN 'retail' THEN
      v_categories := ARRAY['Electronics', 'Clothing', 'Accessories', 'Home & Living', 'Health & Beauty', 'Stationery', 'Toys & Games', 'Other'];
    WHEN 'supermarket' THEN
      v_categories := ARRAY['Beverages', 'Snacks & Confectionery', 'Dairy & Eggs', 'Bakery', 'Canned Goods', 'Cereals & Grains', 'Fruits & Vegetables', 'Meat & Poultry', 'Seafood', 'Frozen Foods', 'Household', 'Personal Care', 'Baby Products', 'Other'];
    WHEN 'pharmacy' THEN
      v_categories := ARRAY['Prescription Drugs', 'Over-the-Counter', 'Vitamins & Supplements', 'First Aid', 'Personal Care', 'Baby Care', 'Medical Devices', 'Skin Care', 'Eye Care', 'Other'];
    WHEN 'restaurant' THEN
      v_categories := ARRAY['Starters', 'Main Course', 'Sides', 'Desserts', 'Beverages', 'Alcoholic Drinks', 'Specials', 'Other'];
    WHEN 'wholesale' THEN
      v_categories := ARRAY['Fast Moving Goods', 'Bulk Items', 'Beverages', 'Household', 'Electronics', 'Stationery', 'Other'];
    ELSE
      v_categories := ARRAY['General', 'Products', 'Services', 'Other'];
  END CASE;

  FOR i IN 1..array_length(v_categories, 1) LOOP
    INSERT INTO public.categories (org_id, branch_id, name, sort_order)
    VALUES (v_org_id, v_branch_id, v_categories[i], i);
  END LOOP;

  -- NOTE: No subscription is created here. StorePilot is pay-to-activate —
  -- the org stays locked (Subscription Required) until a verified HarpoonSMS
  -- payment provisions an active subscription via apply_paid_subscription().

  RETURN jsonb_build_object(
    'org_id', v_org_id,
    'branch_id', v_branch_id,
    'profile_id', v_user_id
  );
END;
$function$;

-- ─── 2. GRACE WINDOW 14 → 3 DAYS ─────────────────────────────────────────────
-- Identical to the live transition_subscription_status EXCEPT the grace_until
-- interval on past_due is now 3 days (was 14). sweep_subscription_lifecycle()
-- overrides grace_until to (period_end + 3d) for precision, but any other
-- caller that moves a sub to past_due now gets the correct 3-day window.

CREATE OR REPLACE FUNCTION public.transition_subscription_status(
  p_subscription_id uuid,
  p_new_status subscription_status,
  p_actor_id uuid DEFAULT NULL::uuid,
  p_reason text DEFAULT NULL::text,
  p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_before public.subscriptions;
  v_after public.subscriptions;
  v_event_type text;
BEGIN
  SELECT * INTO v_before FROM public.subscriptions WHERE id = p_subscription_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'subscription % not found', p_subscription_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF v_before.status = p_new_status THEN
    RETURN v_before;
  END IF;

  v_event_type := CASE p_new_status
    WHEN 'trialing' THEN 'trial_started'
    WHEN 'active' THEN
      CASE v_before.status
        WHEN 'trialing' THEN 'trial_converted'
        WHEN 'past_due' THEN 'payment_recovered'
        WHEN 'paused' THEN 'resumed'
        WHEN 'canceled' THEN 'cancellation_revoked'
        ELSE 'activated'
      END
    WHEN 'past_due' THEN 'payment_failed'
    WHEN 'paused' THEN 'paused'
    WHEN 'canceled' THEN 'canceled'
    WHEN 'expired' THEN 'expired'
  END;

  UPDATE public.subscriptions
  SET status = p_new_status,
      canceled_at = CASE WHEN p_new_status = 'canceled' THEN now() ELSE canceled_at END,
      grace_until = CASE WHEN p_new_status = 'past_due' THEN now() + interval '3 days' ELSE grace_until END
  WHERE id = p_subscription_id
  RETURNING * INTO v_after;

  INSERT INTO public.billing_events (
    org_id, subscription_id, event_type,
    from_plan_id, to_plan_id, from_status, to_status,
    actor_id, payload
  ) VALUES (
    v_after.org_id, v_after.id, v_event_type,
    v_after.plan_id, v_after.plan_id, v_before.status, v_after.status,
    p_actor_id, p_payload || jsonb_build_object('reason', p_reason)
  );

  PERFORM public.record_platform_audit(
    'subscription', p_subscription_id::text, 'update',
    v_after.org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason
  );

  RETURN v_after;
END;
$function$;

-- ─── 3. LIFECYCLE SWEEP (service-role; called by the daily cron) ─────────────
-- Set-based lifecycle transitions. Idempotent — safe to run repeatedly.
--   active         + period ended        → past_due, grace = period_end + 3d
--   past_due       + grace elapsed        → expired
--   trialing       + period/trial ended   → expired (no grace)
--   canceled       + period ended         → expired
-- Returns the orgs that entered grace or expired this run so the cron can
-- notify them.

CREATE OR REPLACE FUNCTION public.sweep_subscription_lifecycle()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := now();
  v_id uuid;
  v_org uuid;
  v_pend timestamptz;
  v_grace timestamptz;
  v_entered jsonb := '[]'::jsonb;
  v_expired jsonb := '[]'::jsonb;
BEGIN
  -- active → past_due (grace = period_end + 3 days)
  FOR v_id, v_org, v_pend IN
    SELECT id, org_id, current_period_end
    FROM public.subscriptions
    WHERE status = 'active' AND current_period_end < v_now
  LOOP
    PERFORM public.transition_subscription_status(
      v_id, 'past_due'::subscription_status, NULL,
      'billing period ended — 3-day grace started');
    UPDATE public.subscriptions
    SET grace_until = v_pend + interval '3 days'
    WHERE id = v_id;
    v_entered := v_entered || jsonb_build_array(jsonb_build_object(
      'org_id', v_org, 'subscription_id', v_id,
      'grace_until', v_pend + interval '3 days'));
  END LOOP;

  -- past_due → expired (grace elapsed)
  FOR v_id, v_org IN
    SELECT id, org_id
    FROM public.subscriptions
    WHERE status = 'past_due'
      AND grace_until IS NOT NULL
      AND grace_until < v_now
  LOOP
    PERFORM public.transition_subscription_status(
      v_id, 'expired'::subscription_status, NULL,
      'grace period elapsed without renewal');
    v_expired := v_expired || jsonb_build_array(jsonb_build_object(
      'org_id', v_org, 'subscription_id', v_id));
  END LOOP;

  -- trialing / canceled → expired (period ended). Trials get no extra grace.
  FOR v_id, v_org IN
    SELECT id, org_id
    FROM public.subscriptions
    WHERE status IN ('trialing', 'canceled')
      AND current_period_end < v_now
  LOOP
    PERFORM public.transition_subscription_status(
      v_id, 'expired'::subscription_status, NULL,
      'period ended');
    v_expired := v_expired || jsonb_build_array(jsonb_build_object(
      'org_id', v_org, 'subscription_id', v_id));
  END LOOP;

  RETURN jsonb_build_object(
    'ran_at', v_now,
    'entered_grace', v_entered,
    'expired', v_expired,
    'counts', jsonb_build_object(
      'entered_grace', jsonb_array_length(v_entered),
      'expired', jsonb_array_length(v_expired))
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.sweep_subscription_lifecycle() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sweep_subscription_lifecycle() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_subscription_lifecycle() TO service_role;

-- ─── 4. REMINDER BOOKKEEPING (service-role) ──────────────────────────────────
-- Idempotent per (org, kind, period_end): returns true the first time a
-- reminder of this kind is recorded for the current period, false thereafter.
-- The cron only sends the email when this returns true.

CREATE OR REPLACE FUNCTION public.record_subscription_reminder(
  p_org_id uuid,
  p_kind text,
  p_period_end timestamptz
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_sub public.subscriptions;
  v_existing text;
BEGIN
  SELECT * INTO v_sub FROM public.subscriptions WHERE org_id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_existing := v_sub.metadata #>> ARRAY['reminders', p_kind, 'period_end'];
  IF v_existing IS NOT NULL AND v_existing = p_period_end::text THEN
    RETURN false;  -- already sent for this period
  END IF;

  UPDATE public.subscriptions
  SET metadata = COALESCE(metadata, '{}'::jsonb)
    || jsonb_build_object('reminders',
         COALESCE(metadata -> 'reminders', '{}'::jsonb)
         || jsonb_build_object(p_kind, jsonb_build_object(
              'period_end', p_period_end,
              'sent_at', now())))
  WHERE org_id = p_org_id;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_subscription_reminder(uuid, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_subscription_reminder(uuid, text, timestamptz) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.record_subscription_reminder(uuid, text, timestamptz) TO service_role;

-- ─── 5. STOP FREE AUTO-RENEWAL ───────────────────────────────────────────────
-- The old ensure_subscription_period() rolled a lapsed period FORWARD for free
-- on every capability read — which under pay-to-activate would mean a
-- subscription never actually expires. Neuter it to a pure read: a new period
-- is set ONLY by apply_paid_subscription() on a verified payment. Lapse is
-- driven by sweep_subscription_lifecycle() + effective_subscription_status().
-- Callers (resolver, loadBillingSnapshot) keep working — they just no longer
-- trigger a free renewal.

CREATE OR REPLACE FUNCTION public.ensure_subscription_period(p_org_id uuid)
RETURNS subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_sub public.subscriptions;
BEGIN
  SELECT * INTO v_sub FROM public.subscriptions WHERE org_id = p_org_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN v_sub;
END;
$function$;

-- ─── 6. CLOSE THE FREE-ACTIVATION BACKDOOR ───────────────────────────────────
-- The old tenant_change_org_plan() would INSERT a brand-new 'active'
-- subscription with a full period when none existed — free access without
-- payment. Under pay-to-activate, a plan can only be *switched* on an already
-- live (paid) subscription; a locked/expired/absent subscription must go
-- through HarpoonSMS checkout. Same signature, INSERT branch removed.

CREATE OR REPLACE FUNCTION public.tenant_change_org_plan(
  p_plan_id uuid,
  p_reason text DEFAULT NULL::text
) RETURNS subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_org_id uuid;
  v_before public.subscriptions;
  v_after public.subscriptions;
  v_eff public.subscription_status;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'tenant_change_org_plan: not authenticated'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT org_id INTO v_org_id FROM public.profiles WHERE id = v_actor;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'tenant_change_org_plan: caller has no profile'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.is_org_admin(v_org_id) THEN
    RAISE EXCEPTION 'tenant_change_org_plan: requires org admin role'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.plans
    WHERE id = p_plan_id AND is_active AND is_public
  ) THEN
    RAISE EXCEPTION 'tenant_change_org_plan: plan % not found, inactive, or not customer-selectable', p_plan_id
      USING ERRCODE = 'no_data_found';
  END IF;

  SELECT * INTO v_before FROM public.subscriptions WHERE org_id = v_org_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant_change_org_plan: no active subscription — complete a checkout to subscribe'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_eff := public.effective_subscription_status(
    v_before.status, v_before.grace_until,
    v_before.current_period_end, v_before.cancel_at_period_end);
  IF NOT public.subscription_status_is_live(v_eff) THEN
    RAISE EXCEPTION 'tenant_change_org_plan: subscription is not active — renew via checkout to change plans'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.subscriptions
  SET plan_id = p_plan_id
  WHERE id = v_before.id
  RETURNING * INTO v_after;

  INSERT INTO public.billing_events (
    org_id, subscription_id, event_type,
    from_plan_id, to_plan_id, from_status, to_status,
    actor_id, payload
  ) VALUES (
    v_after.org_id, v_after.id, 'plan_changed',
    v_before.plan_id, v_after.plan_id, v_before.status, v_after.status,
    v_actor, jsonb_build_object('reason', p_reason, 'source', 'tenant')
  );

  PERFORM public.record_platform_audit(
    'subscription', v_after.id::text, 'update',
    v_after.org_id, NULL,
    to_jsonb(v_before), to_jsonb(v_after), p_reason,
    jsonb_build_object('source', 'tenant')
  );

  RETURN v_after;
END;
$function$;

-- ─── 7. FAST ACCESS-STATE READ (for middleware URL gating) ───────────────────
-- One round-trip for the calling user's org: 'active' (full access),
-- 'grace' (past_due within grace — full access + warnings), or 'locked'
-- (expired/paused/no subscription — block business modules). Mirrors
-- getSubscriptionAccess() in the app. STABLE — no writes.

CREATE OR REPLACE FUNCTION public.my_access_state()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_sub public.subscriptions;
  v_eff public.subscription_status;
BEGIN
  IF v_uid IS NULL THEN RETURN 'locked'; END IF;

  SELECT org_id INTO v_org FROM public.profiles WHERE id = v_uid;
  IF v_org IS NULL THEN RETURN 'locked'; END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE org_id = v_org;
  IF NOT FOUND THEN RETURN 'locked'; END IF;

  v_eff := public.effective_subscription_status(
    v_sub.status, v_sub.grace_until,
    v_sub.current_period_end, v_sub.cancel_at_period_end);

  -- canceled keeps access until its period ends (effective_subscription_status
  -- flips it to expired afterward). past_due = 3-day grace window.
  IF v_eff IN ('active', 'trialing', 'canceled') THEN RETURN 'active'; END IF;
  IF v_eff = 'past_due' THEN RETURN 'grace'; END IF;
  RETURN 'locked';
END;
$function$;

GRANT EXECUTE ON FUNCTION public.my_access_state() TO authenticated;
