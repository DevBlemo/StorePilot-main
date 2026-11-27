-- ============================================================================
-- STOREPILOT — Owner role foundation
-- ─────────────────────────────────────────────────────────────────────────────
-- Establishes "Owner" as the top-level tenant role. Before this migration:
--   • profiles.role for founders was hard-coded 'admin' in complete_signup.
--   • custom_roles had an 'Owner' row with richer perms (incl. manage_billing)
--     but nobody was ever assigned to it — so no one could manage billing.
--   • The custom_roles seed only ran for orgs that existed when migration
--     00007 was applied — new orgs had an empty custom_roles table.
--
-- This migration:
--   1. Rewrites is_org_admin() to recognise 'Owner'.
--   2. Rewrites complete_signup() to seed the 4 built-in roles and assign
--      the founder role = 'Owner'.
--   3. Rewrites invite_employee() to allow Owner callers + refuse to create
--      another Owner through the invite flow.
--   4. Adds a BEFORE INSERT/UPDATE trigger on profiles that blocks:
--        • Assigning 'Owner' to anyone via client API calls.
--        • Demoting or deactivating the last remaining Owner.
--      SECURITY DEFINER functions owned by postgres bypass the trigger
--      because current_user becomes 'postgres' inside them.
--   5. Adds a RESTRICTIVE DELETE policy on custom_roles blocking removal
--      of is_built_in = true rows.
--   6. Backfills existing tenants:
--        • Re-seeds the 4 built-in custom_roles for any org missing them.
--        • Promotes the oldest 'admin' profile per org to 'Owner' (only
--          where no Owner currently exists — highly likely the founder).
-- ============================================================================

-- ─── 1. is_org_admin() now includes 'Owner' ──────────────────────────────────

CREATE OR REPLACE FUNCTION public.is_org_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(
    lower(public.get_user_role()) IN ('owner', 'admin', 'manager', 'super_admin'),
    false
  );
$$;

COMMENT ON FUNCTION public.is_org_admin() IS
  'True when the current user''s role is Owner, admin, manager, or super_admin. Used by RLS to gate destructive actions. Case-insensitive.';

-- ─── 2. complete_signup: seed built-in roles + assign Owner ──────────────────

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
  -- 1. Calling user from auth context
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- 2. User's email
  SELECT email INTO v_user_email FROM auth.users WHERE id = v_user_id;
  IF v_user_email IS NULL THEN
    RAISE EXCEPTION 'User email not found';
  END IF;

  -- 3. Refuse if profile already exists
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user_id) THEN
    RAISE EXCEPTION 'Signup already completed for this user';
  END IF;

  -- 4. URL-safe unique slug
  v_slug := lower(regexp_replace(p_business_name, '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  IF length(v_slug) = 0 THEN
    v_slug := 'business';
  END IF;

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

  -- 6. Seed the 4 built-in custom_roles for this org
  --    (mirrors 00007; kept here so every new org gets them).
  INSERT INTO public.custom_roles (org_id, name, color, is_built_in, sort_order, permissions)
  VALUES
    (
      v_org_id,
      'Owner',
      'bg-orange-500',
      true,
      1,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_billing","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices"]}'::jsonb
    ),
    (
      v_org_id,
      'Administrator',
      'bg-purple-500',
      true,
      2,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices"]}'::jsonb
    ),
    (
      v_org_id,
      'Manager',
      'bg-blue-500',
      true,
      3,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees"]}'::jsonb
    ),
    (
      v_org_id,
      'Cashier',
      'bg-green-500',
      true,
      4,
      '{"pos_enabled":true,"back_office_enabled":false,"pos":["accept_payments"],"back_office":[]}'::jsonb
    )
  ON CONFLICT (org_id, name) DO NOTHING;

  -- 7. Default branch
  INSERT INTO public.branches (org_id, name, is_active)
  VALUES (v_org_id, 'Main Branch', true)
  RETURNING id INTO v_branch_id;

  -- 8. Founder profile — 'Owner' role (not 'admin' as before).
  --    This runs as postgres (SECURITY DEFINER), so the enforce_owner_rules
  --    trigger below lets it through.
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
    'Owner',
    true
  );

  -- 9. Industry-aware default categories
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

-- ─── 3. invite_employee: allow Owner callers, never issue Owner ──────────────

CREATE OR REPLACE FUNCTION public.invite_employee(
  p_email text,
  p_password text,
  p_first_name text,
  p_last_name text,
  p_phone text DEFAULT NULL,
  p_role text DEFAULT 'cashier',
  p_pin text DEFAULT NULL,
  p_branch_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_org_id uuid;
  v_branch uuid;
  v_new_user_id uuid;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT org_id, role, branch_id INTO v_org_id, v_caller_role, v_branch
  FROM public.profiles
  WHERE id = v_caller_id;

  -- Only org admins can invite. Case-insensitive match on role.
  IF lower(coalesce(v_caller_role, '')) NOT IN ('owner', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only administrators can invite employees';
  END IF;

  -- Owner is NOT assignable via invite. It's only set by complete_signup
  -- or by a future "transfer ownership" flow.
  IF lower(coalesce(p_role, '')) = 'owner' THEN
    RAISE EXCEPTION 'The Owner role cannot be assigned through invites';
  END IF;

  IF p_branch_id IS NOT NULL THEN
    v_branch := p_branch_id;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE email = lower(p_email) AND org_id = v_org_id) THEN
    RAISE EXCEPTION 'An employee with this email already exists';
  END IF;

  v_new_user_id := gen_random_uuid();

  INSERT INTO auth.users (
    id, instance_id, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at
  ) VALUES (
    v_new_user_id,
    '00000000-0000-0000-0000-000000000000',
    lower(p_email),
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    now(),
    jsonb_build_object('provider', 'email', 'providers', ARRAY['email']),
    jsonb_build_object('first_name', p_first_name, 'last_name', p_last_name),
    'authenticated',
    'authenticated',
    now(),
    now()
  );

  INSERT INTO auth.identities (
    id, user_id, provider_id, provider, identity_data,
    last_sign_in_at, created_at, updated_at
  ) VALUES (
    gen_random_uuid(),
    v_new_user_id,
    v_new_user_id::text,
    'email',
    jsonb_build_object('sub', v_new_user_id::text, 'email', lower(p_email), 'email_verified', true),
    now(), now(), now()
  );

  INSERT INTO public.profiles (
    id, org_id, branch_id, first_name, last_name, email, phone, role, pin_hash, is_active
  ) VALUES (
    v_new_user_id, v_org_id, v_branch, p_first_name,
    COALESCE(NULLIF(p_last_name, ''), p_first_name),
    lower(p_email), p_phone, p_role, p_pin, true
  );

  RETURN jsonb_build_object('user_id', v_new_user_id, 'email', lower(p_email), 'role', p_role);
END;
$$;

GRANT EXECUTE ON FUNCTION public.invite_employee(text, text, text, text, text, text, text, uuid)
  TO authenticated;

-- ─── 4. Trigger: enforce Owner rules at the database layer ───────────────────
-- This is the final safety net. Direct client updates (useUpdateStaffRole),
-- server actions, and raw SQL all go through this trigger. SECURITY DEFINER
-- functions owned by postgres bypass it naturally because current_user
-- becomes 'postgres' inside them.

CREATE OR REPLACE FUNCTION public.enforce_owner_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_other_owners integer;
  v_other_active_owners integer;
  v_old_role_lc text := lower(coalesce(OLD.role, ''));
  v_new_role_lc text := lower(coalesce(NEW.role, ''));
BEGIN
  -- Only enforce for end-user sessions. Service/admin contexts
  -- (current_user = 'postgres' or 'service_role') bypass.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- Block end-users from inserting a profile with role='Owner'.
  IF (TG_OP = 'INSERT') AND v_new_role_lc = 'owner' THEN
    RAISE EXCEPTION 'The Owner role can only be assigned during signup.';
  END IF;

  IF (TG_OP = 'UPDATE') THEN
    -- Block promoting anyone TO Owner via the API.
    IF v_new_role_lc = 'owner' AND v_old_role_lc <> 'owner' THEN
      RAISE EXCEPTION 'The Owner role cannot be assigned. Use a transfer-ownership flow.';
    END IF;

    -- Block demoting the last Owner.
    IF v_old_role_lc = 'owner' AND v_new_role_lc <> 'owner' THEN
      SELECT count(*) INTO v_other_owners
      FROM public.profiles
      WHERE org_id = OLD.org_id
        AND lower(role) = 'owner'
        AND id <> OLD.id;

      IF v_other_owners = 0 THEN
        RAISE EXCEPTION 'Cannot change role: % is the only Owner of this business.', OLD.email;
      END IF;
    END IF;

    -- Block deactivating the last active Owner.
    IF v_old_role_lc = 'owner'
       AND OLD.is_active = true
       AND NEW.is_active = false THEN
      SELECT count(*) INTO v_other_active_owners
      FROM public.profiles
      WHERE org_id = OLD.org_id
        AND lower(role) = 'owner'
        AND is_active = true
        AND id <> OLD.id;

      IF v_other_active_owners = 0 THEN
        RAISE EXCEPTION 'Cannot deactivate the last active Owner.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_enforce_owner_rules ON public.profiles;
CREATE TRIGGER profiles_enforce_owner_rules
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_owner_rules();

-- ─── 5. Protect built-in custom_roles from deletion ──────────────────────────
-- Existing permissive policy (role_tenant FOR ALL) already allows DELETE
-- for tenant members. We add a RESTRICTIVE policy that's ANDed onto it so
-- is_built_in=true rows can never be deleted, even by admins.

DROP POLICY IF EXISTS custom_roles_no_delete_built_in ON public.custom_roles;
CREATE POLICY custom_roles_no_delete_built_in ON public.custom_roles
  AS RESTRICTIVE
  FOR DELETE
  USING (is_built_in = false);

-- ─── 6. Backfill: seed missing built-in roles for every existing org ─────────

INSERT INTO public.custom_roles (org_id, name, color, is_built_in, sort_order, permissions)
SELECT
  o.id,
  d.name,
  d.color,
  true,
  d.sort_order,
  d.permissions::jsonb
FROM public.organisations o
CROSS JOIN (VALUES
  (
    'Owner',
    'bg-orange-500',
    1,
    '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_billing","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices"]}'
  ),
  (
    'Administrator',
    'bg-purple-500',
    2,
    '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices"]}'
  ),
  (
    'Manager',
    'bg-blue-500',
    3,
    '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees"]}'
  ),
  (
    'Cashier',
    'bg-green-500',
    4,
    '{"pos_enabled":true,"back_office_enabled":false,"pos":["accept_payments"],"back_office":[]}'
  )
) AS d(name, color, sort_order, permissions)
ON CONFLICT (org_id, name) DO NOTHING;

-- ─── 7. Backfill: promote the founder of each existing org to Owner ──────────
-- Heuristic: the oldest admin profile in each org is almost certainly the
-- founder (they signed up first, before being able to invite anyone else).
-- We only touch orgs that have no Owner yet.

WITH first_admins AS (
  SELECT DISTINCT ON (p.org_id) p.id
  FROM public.profiles p
  WHERE lower(p.role) = 'admin'
    AND NOT EXISTS (
      SELECT 1 FROM public.profiles p2
      WHERE p2.org_id = p.org_id
        AND lower(p2.role) = 'owner'
    )
  ORDER BY p.org_id, p.created_at ASC
)
UPDATE public.profiles
SET role = 'Owner'
WHERE id IN (SELECT id FROM first_admins);
