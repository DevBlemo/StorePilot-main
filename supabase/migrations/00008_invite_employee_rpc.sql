-- ============================================================================
-- STOREPILOT — Invite Employee RPC (Phase 1)
-- ─────────────────────────────────────────────────────────────────────────────
-- Creates an employee (auth.user + profile) without sending a confirmation
-- email. The employee can later use "forgot password" to set their own
-- password, or an admin can provide them with their temporary password.
--
-- Runs as SECURITY DEFINER to bypass RLS and access auth.users directly.
-- Only callable by authenticated users with admin/super_admin role.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.invite_employee(
  p_email text,
  p_password text,
  p_first_name text,
  p_last_name text,
  p_phone text DEFAULT NULL,
  p_role public.user_role DEFAULT 'cashier',
  p_pin text DEFAULT NULL,
  p_branch_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_org_id uuid;
  v_branch uuid;
  v_new_user_id uuid;
BEGIN
  -- 1. Verify caller is authenticated and is admin
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT org_id, role::text, branch_id INTO v_org_id, v_caller_role, v_branch
  FROM public.profiles
  WHERE id = v_caller_id;

  IF v_caller_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only administrators can invite employees';
  END IF;

  -- Use provided branch_id or caller's branch
  IF p_branch_id IS NOT NULL THEN
    v_branch := p_branch_id;
  END IF;

  -- 2. Check if email already exists in profiles
  IF EXISTS (SELECT 1 FROM public.profiles WHERE email = lower(p_email) AND org_id = v_org_id) THEN
    RAISE EXCEPTION 'An employee with this email already exists';
  END IF;

  -- 3. Create auth user with confirmed email (no OTP needed)
  v_new_user_id := gen_random_uuid();

  INSERT INTO auth.users (
    id,
    instance_id,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    aud,
    role,
    created_at,
    updated_at
  ) VALUES (
    v_new_user_id,
    '00000000-0000-0000-0000-000000000000',
    lower(p_email),
    crypt(p_password, gen_salt('bf')),
    now(),  -- Pre-confirmed — no email verification needed
    jsonb_build_object('provider', 'email', 'providers', ARRAY['email']),
    jsonb_build_object('first_name', p_first_name, 'last_name', p_last_name),
    'authenticated',
    'authenticated',
    now(),
    now()
  );

  -- 4. Create identity for email provider
  INSERT INTO auth.identities (
    id,
    user_id,
    provider_id,
    provider,
    identity_data,
    last_sign_in_at,
    created_at,
    updated_at
  ) VALUES (
    gen_random_uuid(),
    v_new_user_id,
    v_new_user_id::text,
    'email',
    jsonb_build_object(
      'sub', v_new_user_id::text,
      'email', lower(p_email),
      'email_verified', true
    ),
    now(),
    now(),
    now()
  );

  -- 5. Create profile
  INSERT INTO public.profiles (
    id, org_id, branch_id, first_name, last_name, email, phone, role, pin_hash, is_active
  ) VALUES (
    v_new_user_id,
    v_org_id,
    v_branch,
    p_first_name,
    COALESCE(NULLIF(p_last_name, ''), p_first_name),
    lower(p_email),
    p_phone,
    p_role,
    p_pin,
    true
  );

  RETURN jsonb_build_object(
    'user_id', v_new_user_id,
    'email', lower(p_email),
    'role', p_role::text
  );
END;
$$;

-- Grant execute to authenticated users (RPC checks admin role internally)
GRANT EXECUTE ON FUNCTION public.invite_employee(text, text, text, text, text, public.user_role, text, uuid)
  TO authenticated;
