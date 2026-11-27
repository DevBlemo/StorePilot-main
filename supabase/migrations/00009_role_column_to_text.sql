-- ============================================================================
-- STOREPILOT — Change profiles.role from enum to text (Phase 1)
-- ─────────────────────────────────────────────────────────────────────────────
-- The user_role enum only has 5 values (super_admin, admin, manager, cashier,
-- accountant). Custom roles like "Supervisor" can't be stored in an enum
-- without ALTER TYPE which is restrictive.
--
-- Fix: change the column to text so any role name (built-in or custom) works.
-- The custom_roles table is the source of truth for what roles exist.
-- ============================================================================

-- 1. Change profiles.role from enum to text
ALTER TABLE public.profiles
  ALTER COLUMN role TYPE text USING role::text;

-- 2. Set a default
ALTER TABLE public.profiles
  ALTER COLUMN role SET DEFAULT 'cashier';

-- 3. Update the invite_employee function to accept text instead of enum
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

  IF v_caller_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only administrators can invite employees';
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

-- 4. Update the complete_signup function to use text role too
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT auth.jwt()->>'user_role';
$$;
