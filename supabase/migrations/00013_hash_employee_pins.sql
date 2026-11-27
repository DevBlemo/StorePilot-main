-- ============================================================================
-- STOREPILOT — Hash employee POS PINs
-- ─────────────────────────────────────────────────────────────────────────────
-- The pin_hash column has been storing PINs in plaintext (per a TODO in
-- use-staff.ts). Anyone with DB read access could see every cashier's PIN.
-- This migration:
--   1. Backfills existing rows by bcrypt-hashing any PIN that isn't already
--      a bcrypt string (`$2a$…`, `$2b$…`, `$2y$…`).
--   2. Adds set_employee_pin() and clear_employee_pin() RPCs that hash on
--      the way in. Only org admins (Owner/Admin/Manager/super_admin) may
--      call them. PINs must be exactly 4 digits.
--   3. Adds verify_employee_pin() — looks up a profile in the caller's org
--      whose hashed PIN matches the supplied plaintext. Returns the matching
--      profile id + name (no PIN). Foundation for the future POS terminal
--      "switch cashier" flow; safe to ship now.
--   4. Updates invite_employee() to hash the PIN before storing (so new
--      invites with a PIN never store plaintext).
--
-- After this migration, plaintext PINs are GONE from the database. The
-- Owner cannot recover an existing PIN — only set a new one or clear it.
-- ============================================================================

-- ─── 1. Backfill: hash any plaintext PIN already in the table ────────────────
-- bcrypt hashes always start with `$2`. Anything else is plaintext (or empty).

UPDATE public.profiles
SET pin_hash = extensions.crypt(pin_hash, extensions.gen_salt('bf'))
WHERE pin_hash IS NOT NULL
  AND length(pin_hash) > 0
  AND pin_hash !~ '^\$2[aby]\$';

-- ─── 2. set_employee_pin(target_user_id, plain_pin) ──────────────────────────

CREATE OR REPLACE FUNCTION public.set_employee_pin(
  p_target_user_id uuid,
  p_plain_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_caller_org uuid;
  v_target_org uuid;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_plain_pin !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'PIN must be exactly 4 digits';
  END IF;

  SELECT org_id, role INTO v_caller_org, v_caller_role
  FROM public.profiles
  WHERE id = v_caller_id;

  IF lower(coalesce(v_caller_role, '')) NOT IN ('owner', 'admin', 'manager', 'super_admin') THEN
    RAISE EXCEPTION 'Only administrators can set employee PINs';
  END IF;

  SELECT org_id INTO v_target_org
  FROM public.profiles
  WHERE id = p_target_user_id;

  IF v_target_org IS NULL THEN
    RAISE EXCEPTION 'Employee not found';
  END IF;

  IF v_target_org <> v_caller_org THEN
    RAISE EXCEPTION 'Employee belongs to a different organisation';
  END IF;

  UPDATE public.profiles
  SET pin_hash = extensions.crypt(p_plain_pin, extensions.gen_salt('bf'))
  WHERE id = p_target_user_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_employee_pin(uuid, text) TO authenticated;

-- ─── 3. clear_employee_pin(target_user_id) ───────────────────────────────────

CREATE OR REPLACE FUNCTION public.clear_employee_pin(p_target_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_caller_org uuid;
  v_target_org uuid;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT org_id, role INTO v_caller_org, v_caller_role
  FROM public.profiles
  WHERE id = v_caller_id;

  IF lower(coalesce(v_caller_role, '')) NOT IN ('owner', 'admin', 'manager', 'super_admin') THEN
    RAISE EXCEPTION 'Only administrators can clear employee PINs';
  END IF;

  SELECT org_id INTO v_target_org
  FROM public.profiles
  WHERE id = p_target_user_id;

  IF v_target_org IS NULL THEN
    RAISE EXCEPTION 'Employee not found';
  END IF;

  IF v_target_org <> v_caller_org THEN
    RAISE EXCEPTION 'Employee belongs to a different organisation';
  END IF;

  UPDATE public.profiles
  SET pin_hash = NULL
  WHERE id = p_target_user_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.clear_employee_pin(uuid) TO authenticated;

-- ─── 4. verify_employee_pin(plain_pin) ───────────────────────────────────────
-- Returns the matching profile id + name when a cashier in the caller's org
-- has a PIN that hashes to the supplied plaintext. Returns null otherwise.
-- The plaintext is never stored or echoed; only the hash comparison happens.
-- This is the building block for the POS terminal "switch cashier" flow.

CREATE OR REPLACE FUNCTION public.verify_employee_pin(p_plain_pin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_org uuid;
  v_match record;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_plain_pin !~ '^\d{4}$' THEN
    RETURN jsonb_build_object('match', false);
  END IF;

  SELECT org_id INTO v_caller_org
  FROM public.profiles
  WHERE id = v_caller_id;

  IF v_caller_org IS NULL THEN
    RETURN jsonb_build_object('match', false);
  END IF;

  -- Find a profile in the same org whose stored hash matches the plaintext.
  -- crypt(plain, hash) re-hashes plain with the salt embedded in `hash` and
  -- returns hash if it matches.
  SELECT id, first_name, last_name, role, branch_id
  INTO v_match
  FROM public.profiles
  WHERE org_id = v_caller_org
    AND is_active = true
    AND pin_hash IS NOT NULL
    AND extensions.crypt(p_plain_pin, pin_hash) = pin_hash
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('match', false);
  END IF;

  RETURN jsonb_build_object(
    'match', true,
    'user_id', v_match.id,
    'first_name', v_match.first_name,
    'last_name', v_match.last_name,
    'role', v_match.role,
    'branch_id', v_match.branch_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.verify_employee_pin(text) TO authenticated;

-- ─── 5. invite_employee: hash the PIN if one is supplied ─────────────────────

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

  -- Hash the PIN if provided. Reject if it isn't 4 digits.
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

  INSERT INTO public.profiles (
    id, org_id, branch_id, first_name, last_name, email, phone, role, pin_hash, is_active
  ) VALUES (
    v_new_user_id, v_org_id, v_branch, p_first_name,
    COALESCE(NULLIF(p_last_name, ''), p_first_name),
    lower(p_email), p_phone, p_role, v_pin_hash, true
  );

  RETURN jsonb_build_object('user_id', v_new_user_id, 'email', lower(p_email), 'role', p_role);
END;
$$;

GRANT EXECUTE ON FUNCTION public.invite_employee(text, text, text, text, text, text, text, uuid)
  TO authenticated;
