-- ============================================================================
-- STOREPILOT — Force password change for invited employees
-- ─────────────────────────────────────────────────────────────────────────────
-- New profiles created via invite_employee() get must_change_password=true.
-- The dashboard layout server component checks this flag on every request
-- and redirects the user to /set-password until they pick their own.
--
-- Existing users (the original founder + already-onboarded employees) keep
-- the default of false, so this is non-disruptive on rollout.
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.must_change_password IS
  'When true, the user is forced to set a new password before doing anything else in the app. Set on invite, cleared after the user submits a new password.';

-- Update invite_employee to flag new invitees.
-- (Same body as 00013 with the must_change_password=true addition on insert.)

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
  v_pin_hash text;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT org_id, role, branch_id INTO v_org_id, v_caller_role, v_branch
  FROM public.profiles
  WHERE id = v_caller_id;

  IF lower(coalesce(v_caller_role, '')) NOT IN ('owner', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only administrators can invite employees';
  END IF;

  IF lower(coalesce(p_role, '')) = 'owner' THEN
    RAISE EXCEPTION 'The Owner role cannot be assigned through invites';
  END IF;

  IF p_branch_id IS NOT NULL THEN
    v_branch := p_branch_id;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE email = lower(p_email) AND org_id = v_org_id) THEN
    RAISE EXCEPTION 'An employee with this email already exists';
  END IF;

  IF p_pin IS NOT NULL AND length(p_pin) > 0 THEN
    IF p_pin !~ '^\d{4}$' THEN
      RAISE EXCEPTION 'PIN must be exactly 4 digits';
    END IF;
    v_pin_hash := extensions.crypt(p_pin, extensions.gen_salt('bf'));
  ELSE
    v_pin_hash := NULL;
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

  -- Profile row — must_change_password=true so the user is forced to
  -- set their own password on first login.
  INSERT INTO public.profiles (
    id, org_id, branch_id, first_name, last_name, email, phone, role,
    pin_hash, is_active, must_change_password
  ) VALUES (
    v_new_user_id, v_org_id, v_branch, p_first_name,
    COALESCE(NULLIF(p_last_name, ''), p_first_name),
    lower(p_email), p_phone, p_role, v_pin_hash, true, true
  );

  RETURN jsonb_build_object('user_id', v_new_user_id, 'email', lower(p_email), 'role', p_role);
END;
$$;

GRANT EXECUTE ON FUNCTION public.invite_employee(text, text, text, text, text, text, text, uuid)
  TO authenticated;
