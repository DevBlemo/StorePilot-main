-- ============================================================================
-- STOREPILOT — Fix complete_signup: seed categories with branch_id
-- ─────────────────────────────────────────────────────────────────────────────
-- 00041_branch_scope_catalog made categories.branch_id NOT NULL, but
-- complete_signup (last redefined in 00017) still inserted categories
-- without one. Every fresh signup blew up on the not-null constraint.
--
-- Fix: pass v_branch_id (the just-created Main Branch) into the seed
-- INSERT. No other body changes — the function is otherwise the same as
-- the 00017 definition, restated here in full because plpgsql functions
-- have no diff-based update mechanism.
-- ============================================================================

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
    INSERT INTO public.categories (org_id, branch_id, name, sort_order)
    VALUES (v_org_id, v_branch_id, v_categories[i], i);
  END LOOP;

  RETURN jsonb_build_object(
    'org_id', v_org_id,
    'branch_id', v_branch_id,
    'profile_id', v_user_id
  );
END;
$$;
