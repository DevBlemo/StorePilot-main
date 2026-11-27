-- ============================================================================
-- STOREPILOT — Multi-branch employees (Phase C)
-- ─────────────────────────────────────────────────────────────────────────────
-- Promotes profile_branches (scaffolded in 00017) from "shadow table" to the
-- authoritative source of which branches an employee can work at.
-- profiles.branch_id stays as a "primary branch" hint so the invite UI can
-- pick a default and so legacy single-branch queries keep working — but
-- the join table is what scoping decisions are based on going forward.
--
-- Owner model (per the user's "Option C"):
--   * Owners are normal profiles with the 'Owner' role.
--   * They're auto-assigned to every branch in their org.
--   * A trigger on branches AFTER INSERT keeps that promise — every newly
--     created branch picks up every existing Owner of the org as a member.
--
-- New invite_employee signature accepts a branch_ids array. Empty/null
-- falls back to the caller's home branch so older client code that hasn't
-- been redeployed degrades gracefully.
-- ============================================================================

-- ─── 1. Backfill: every Owner gets a profile_branches row for every branch
--                    in their org. is_primary mirrors profiles.branch_id.

INSERT INTO public.profile_branches (profile_id, branch_id, org_id, is_primary)
SELECT
  p.id,
  b.id,
  p.org_id,
  (b.id = p.branch_id)
FROM public.profiles p
JOIN public.branches b ON b.org_id = p.org_id
WHERE lower(coalesce(p.role, '')) = 'owner'
ON CONFLICT (profile_id, branch_id) DO NOTHING;

-- ─── 2. Trigger: when a new branch is created, auto-add every Owner of
--                  the same org to profile_branches for that branch.

CREATE OR REPLACE FUNCTION public.tg_assign_owners_to_new_branch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profile_branches (profile_id, branch_id, org_id, is_primary)
  SELECT p.id, NEW.id, NEW.org_id, false
  FROM public.profiles p
  WHERE p.org_id = NEW.org_id
    AND lower(coalesce(p.role, '')) = 'owner'
  ON CONFLICT (profile_id, branch_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS branches_assign_owners ON public.branches;
CREATE TRIGGER branches_assign_owners
  AFTER INSERT ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.tg_assign_owners_to_new_branch();

-- ─── 3. Replace invite_employee with the multi-branch variant.

DROP FUNCTION IF EXISTS public.invite_employee(text, text, text, text, text, text, text, uuid);

CREATE OR REPLACE FUNCTION public.invite_employee(
  p_email      text,
  p_password   text,
  p_first_name text,
  p_last_name  text,
  p_phone      text  DEFAULT NULL,
  p_role       text  DEFAULT 'cashier',
  p_pin        text  DEFAULT NULL,
  p_branch_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller_id      uuid;
  v_caller_role    text;
  v_caller_branch  uuid;
  v_org_id         uuid;
  v_new_user_id    uuid;
  v_pin_hash       text;
  v_primary_branch uuid;
  v_branch_id      uuid;
  v_invalid_count  int;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT org_id, role, branch_id
    INTO v_org_id, v_caller_role, v_caller_branch
  FROM public.profiles
  WHERE id = v_caller_id;

  IF lower(coalesce(v_caller_role, '')) NOT IN ('owner', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only administrators can invite employees';
  END IF;

  IF lower(coalesce(p_role, '')) = 'owner' THEN
    RAISE EXCEPTION 'The Owner role cannot be assigned through invites';
  END IF;

  -- Default to the caller's home branch when nothing was supplied.
  IF p_branch_ids IS NULL OR array_length(p_branch_ids, 1) IS NULL THEN
    IF v_caller_branch IS NULL THEN
      RAISE EXCEPTION 'No branches selected and caller has no home branch';
    END IF;
    p_branch_ids := ARRAY[v_caller_branch];
  END IF;

  -- Make sure every branch belongs to the caller's org. Cross-tenant
  -- assignments would silently fail RLS later; better to reject loudly.
  SELECT count(*)
    INTO v_invalid_count
  FROM unnest(p_branch_ids) AS bid
  WHERE NOT EXISTS (
    SELECT 1 FROM public.branches b
    WHERE b.id = bid AND b.org_id = v_org_id
  );
  IF v_invalid_count > 0 THEN
    RAISE EXCEPTION 'One or more branches are not in your organisation';
  END IF;

  v_primary_branch := p_branch_ids[1];

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE email = lower(p_email) AND org_id = v_org_id
  ) THEN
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
    raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at,
    confirmation_token, recovery_token,
    email_change, email_change_token_new, email_change_token_current,
    reauthentication_token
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
    now(),
    '', '',
    '', '', '',
    ''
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
    id, org_id, branch_id, first_name, last_name, email, phone, role,
    pin_hash, is_active, must_change_password
  ) VALUES (
    v_new_user_id, v_org_id, v_primary_branch, p_first_name,
    COALESCE(NULLIF(p_last_name, ''), p_first_name),
    lower(p_email), p_phone, p_role, v_pin_hash, true, true
  );

  -- Authoritative branch assignments. is_primary mirrors the profile's
  -- single-branch hint so existing single-branch UI keeps making sense.
  FOREACH v_branch_id IN ARRAY p_branch_ids LOOP
    INSERT INTO public.profile_branches (profile_id, branch_id, org_id, is_primary)
    VALUES (
      v_new_user_id,
      v_branch_id,
      v_org_id,
      v_branch_id = v_primary_branch
    )
    ON CONFLICT (profile_id, branch_id) DO NOTHING;
  END LOOP;

  RETURN jsonb_build_object(
    'user_id', v_new_user_id,
    'email', lower(p_email),
    'role', p_role,
    'branch_ids', p_branch_ids
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.invite_employee(text, text, text, text, text, text, text, uuid[])
  TO authenticated;
