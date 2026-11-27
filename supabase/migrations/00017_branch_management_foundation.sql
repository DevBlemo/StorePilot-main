-- ============================================================================
-- STOREPILOT — Branch management foundation (Phase 1)
-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Bumps the default `max_branches` plan limit from 1 → 10. Bills aren't
--    live yet, so all orgs get the bumped limit; once billing webhooks are
--    wired up they'll update `features.max_branches` based on the tier the
--    org is paying for. Reading code in createBranchAction already pulls
--    from this column, so no app changes are needed for the limit itself.
--
-- 2. Adds public.profile_branches — a join table that lets one employee
--    be assigned to many branches. Schema is in place now so future
--    multi-branch UI can light up without another migration. The current
--    UI/RPCs still treat profiles.branch_id as the employee's single home
--    branch; this table is mirrored for backfill but not yet read from.
-- ============================================================================

-- ─── 1. Bump max_branches for existing orgs ──────────────────────────────────

UPDATE public.organisations
SET features = jsonb_set(
  COALESCE(features, '{}'::jsonb),
  '{max_branches}',
  '10',
  true
)
WHERE COALESCE((features->>'max_branches')::int, 0) < 10;

-- ─── 1b. Update complete_signup so new orgs get max_branches=10 ──────────────
-- Body is identical to 00012 except for the bumped max_branches default.
-- Copied wholesale rather than patched in-place because Postgres has no
-- syntax to alter a single literal inside a function body.

CREATE OR REPLACE FUNCTION public.complete_signup(
  p_business_name text,
  p_industry public.industry_type,
  p_first_name text,
  p_last_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
      'payment_methods_enabled', jsonb_build_array('cash')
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
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_billing","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices"]}'::jsonb),
    (v_org_id, 'Administrator', 'bg-purple-500', true, 2,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices"]}'::jsonb),
    (v_org_id, 'Manager', 'bg-blue-500', true, 3,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees"]}'::jsonb),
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
    INSERT INTO public.categories (org_id, name, sort_order)
    VALUES (v_org_id, v_categories[i], i);
  END LOOP;

  RETURN jsonb_build_object(
    'org_id', v_org_id,
    'branch_id', v_branch_id,
    'profile_id', v_user_id
  );
END;
$$;

-- ─── 2. profile_branches join table ──────────────────────────────────────────

CREATE TABLE public.profile_branches (
  profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  branch_id   uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  is_primary  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, branch_id)
);

COMMENT ON TABLE public.profile_branches IS
  'Multi-branch employee assignments. Currently mirrored from profiles.branch_id; the application still treats profiles.branch_id as the home branch. Future multi-branch UI will read from this table and let one employee work across many locations.';

CREATE INDEX idx_profile_branches_profile ON public.profile_branches(profile_id);
CREATE INDEX idx_profile_branches_branch ON public.profile_branches(branch_id);
CREATE INDEX idx_profile_branches_org ON public.profile_branches(org_id);

ALTER TABLE public.profile_branches ENABLE ROW LEVEL SECURITY;

CREATE POLICY pb_tenant ON public.profile_branches
  FOR ALL
  USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.profile_branches TO authenticated;

-- Backfill: every profile that already has a branch gets a primary
-- assignment. Idempotent via ON CONFLICT DO NOTHING.
INSERT INTO public.profile_branches (profile_id, branch_id, org_id, is_primary)
SELECT id, branch_id, org_id, true
FROM public.profiles
WHERE branch_id IS NOT NULL
ON CONFLICT (profile_id, branch_id) DO NOTHING;
