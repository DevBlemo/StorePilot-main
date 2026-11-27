-- ============================================================================
-- STOREPILOT — Signup RPC (Phase 1)
-- ─────────────────────────────────────────────────────────────────────────────
-- Provisions a new tenant atomically: organisation + branch + profile.
--
-- Why a SECURITY DEFINER function?
-- ─────────────────────────────────
-- When a user first signs up via Supabase Auth, they have no profile row yet,
-- so their JWT contains no `tenant_id` claim. RLS policies on `organisations`,
-- `branches`, and `profiles` would block their first INSERTs.
--
-- This function runs with the privileges of its owner (postgres role) and
-- bypasses RLS for the duration of the call. It is the ONLY way to create
-- a new tenant. After it returns, the user must sign out and back in so the
-- JWT picks up the new claims via the custom_access_token_hook.
--
-- Safety:
--   * The function only operates on the auth.uid() of the calling user.
--   * It refuses to create a new tenant if a profile already exists for them.
--   * Slug is generated from business_name and made unique with a suffix.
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

  -- 8. Return the created IDs
  RETURN jsonb_build_object(
    'org_id', v_org_id,
    'branch_id', v_branch_id,
    'profile_id', v_user_id
  );
END;
$$;

-- Allow authenticated users to call the function
GRANT EXECUTE ON FUNCTION public.complete_signup(text, public.industry_type, text, text)
  TO authenticated;

COMMENT ON FUNCTION public.complete_signup IS
  'Provisions a new tenant (org + branch + profile) for the calling user. Bypasses RLS via SECURITY DEFINER. Caller must re-authenticate after to refresh JWT claims.';
