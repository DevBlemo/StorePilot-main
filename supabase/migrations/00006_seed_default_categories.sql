-- ============================================================================
-- STOREPILOT — Seed Default Categories on Signup (Phase 1)
-- ─────────────────────────────────────────────────────────────────────────────
-- Updates the complete_signup RPC to create a set of starter categories
-- for the new organisation, based on their industry type.
--
-- This ensures new users see useful categories immediately instead of
-- an empty dropdown when they try to add their first product.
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
  -- 1. Get the calling user from auth context
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- 2. Get user's email from auth.users
  SELECT email INTO v_user_email FROM auth.users WHERE id = v_user_id;
  IF v_user_email IS NULL THEN
    RAISE EXCEPTION 'User email not found';
  END IF;

  -- 3. Refuse if profile already exists (signup already completed)
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user_id) THEN
    RAISE EXCEPTION 'Signup already completed for this user';
  END IF;

  -- 4. Generate a URL-safe slug from business name
  v_slug := lower(regexp_replace(p_business_name, '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  IF length(v_slug) = 0 THEN
    v_slug := 'business';
  END IF;

  -- Ensure slug uniqueness
  v_final_slug := v_slug;
  WHILE EXISTS (SELECT 1 FROM public.organisations WHERE slug = v_final_slug) LOOP
    v_slug_suffix := v_slug_suffix + 1;
    v_final_slug := v_slug || '-' || v_slug_suffix::text;
  END LOOP;

  -- 5. Create the organisation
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
      'max_branches', 1,
      'max_users', 5,
      'max_products', 500
    )
  )
  RETURNING id INTO v_org_id;

  -- 6. Create the default branch
  INSERT INTO public.branches (org_id, name, is_active)
  VALUES (v_org_id, 'Main Branch', true)
  RETURNING id INTO v_branch_id;

  -- 7. Create the profile (admin role for the founder)
  INSERT INTO public.profiles (
    id, org_id, branch_id, first_name, last_name, email, role, is_active
  )
  VALUES (
    v_user_id,
    v_org_id,
    v_branch_id,
    p_first_name,
    p_last_name,
    v_user_email,
    'admin',
    true
  );

  -- 8. Seed default categories based on industry
  CASE p_industry
    WHEN 'retail' THEN
      v_categories := ARRAY[
        'Electronics', 'Clothing', 'Accessories', 'Home & Living',
        'Health & Beauty', 'Stationery', 'Toys & Games', 'Other'
      ];
    WHEN 'supermarket' THEN
      v_categories := ARRAY[
        'Beverages', 'Snacks & Confectionery', 'Dairy & Eggs', 'Bakery',
        'Canned Goods', 'Cereals & Grains', 'Fruits & Vegetables',
        'Meat & Poultry', 'Seafood', 'Frozen Foods', 'Household',
        'Personal Care', 'Baby Products', 'Other'
      ];
    WHEN 'pharmacy' THEN
      v_categories := ARRAY[
        'Prescription Drugs', 'Over-the-Counter', 'Vitamins & Supplements',
        'First Aid', 'Personal Care', 'Baby Care', 'Medical Devices',
        'Skin Care', 'Eye Care', 'Other'
      ];
    WHEN 'restaurant' THEN
      v_categories := ARRAY[
        'Starters', 'Main Course', 'Sides', 'Desserts',
        'Beverages', 'Alcoholic Drinks', 'Specials', 'Other'
      ];
    WHEN 'wholesale' THEN
      v_categories := ARRAY[
        'Fast Moving Goods', 'Bulk Items', 'Beverages',
        'Household', 'Electronics', 'Stationery', 'Other'
      ];
    ELSE
      -- 'custom' or any other
      v_categories := ARRAY[
        'General', 'Products', 'Services', 'Other'
      ];
  END CASE;

  -- Insert the categories with sequential sort_order
  FOR i IN 1..array_length(v_categories, 1) LOOP
    INSERT INTO public.categories (org_id, name, sort_order)
    VALUES (v_org_id, v_categories[i], i);
  END LOOP;

  -- 9. Return the created IDs
  RETURN jsonb_build_object(
    'org_id', v_org_id,
    'branch_id', v_branch_id,
    'profile_id', v_user_id
  );
END;
$$;
