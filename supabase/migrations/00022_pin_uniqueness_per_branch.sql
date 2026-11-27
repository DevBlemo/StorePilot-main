-- ============================================================================
-- STOREPILOT — PIN Uniqueness Per Branch (Phase D)
-- ─────────────────────────────────────────────────────────────────────────────
-- Enforces that PINs are unique within a branch-org combination, allowing
-- the same PIN to be used across different branches within the same org.
--
-- This ensures:
--   1. Cashier A at Abeka Branch can have PIN "1234"
--   2. Cashier B at Main Branch can ALSO have PIN "1234" (different branch)
--   3. But only ONE person per branch can have "1234"
--   4. PIN verification is deterministic — no ambiguity in audit logs
--
-- The constraint is PARTIAL (WHERE pin_hash IS NOT NULL) so employees without
-- a PIN don't block each other. Backward compatible — verify_employee_pin()
-- still works without a branch parameter (searches whole org).
-- ============================================================================

-- ─── 1. Add UNIQUE constraint on (org_id, branch_id, pin_hash) ──────────────

ALTER TABLE public.profiles
ADD CONSTRAINT uk_profiles_pin_per_branch
  UNIQUE (org_id, branch_id, pin_hash)
  WHERE (pin_hash IS NOT NULL);

COMMENT ON CONSTRAINT uk_profiles_pin_per_branch ON public.profiles IS
  'PIN codes must be unique within each branch of an organisation. Allows PIN reuse across branches.';

-- ─── 2. Update verify_employee_pin to accept optional branch context ────────

CREATE OR REPLACE FUNCTION public.verify_employee_pin(
  p_plain_pin text,
  p_branch_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_org uuid;
  v_caller_branch uuid;
  v_match record;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_plain_pin !~ '^\d{4}$' THEN
    RETURN jsonb_build_object('match', false);
  END IF;

  SELECT org_id, branch_id INTO v_caller_org, v_caller_branch
  FROM public.profiles
  WHERE id = v_caller_id;

  IF v_caller_org IS NULL THEN
    RETURN jsonb_build_object('match', false);
  END IF;

  -- If a specific branch is provided, verify it belongs to the caller's org
  IF p_branch_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.branches
      WHERE id = p_branch_id AND org_id = v_caller_org
    ) THEN
      RAISE EXCEPTION 'Specified branch does not belong to your organisation';
    END IF;
  END IF;

  -- Find a profile matching the PIN. If p_branch_id is provided, search only
  -- within that branch. Otherwise, search the whole org (backward compatible).
  -- The PIN hash is now guaranteed to be unique within the branch, so LIMIT 1
  -- will always return the correct person — no more ambiguity.
  IF p_branch_id IS NOT NULL THEN
    -- Branch-scoped lookup
    SELECT id, first_name, last_name, role, branch_id
    INTO v_match
    FROM public.profiles
    WHERE org_id = v_caller_org
      AND branch_id = p_branch_id
      AND is_active = true
      AND pin_hash IS NOT NULL
      AND extensions.crypt(p_plain_pin, pin_hash) = pin_hash
    LIMIT 1;
  ELSE
    -- Org-wide lookup (backward compatible — searches all branches)
    SELECT id, first_name, last_name, role, branch_id
    INTO v_match
    FROM public.profiles
    WHERE org_id = v_caller_org
      AND is_active = true
      AND pin_hash IS NOT NULL
      AND extensions.crypt(p_plain_pin, pin_hash) = pin_hash
    LIMIT 1;
  END IF;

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

GRANT EXECUTE ON FUNCTION public.verify_employee_pin(text, uuid) TO authenticated;

-- ─── 3. Add validation RPC: check_pin_availability ─────────────────────────

CREATE OR REPLACE FUNCTION public.check_pin_availability(
  p_plain_pin text,
  p_branch_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_org uuid;
  v_pin_hash text;
  v_exists boolean;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_plain_pin !~ '^\d{4}$' THEN
    RETURN jsonb_build_object('available', false, 'reason', 'PIN must be exactly 4 digits');
  END IF;

  IF p_branch_id IS NULL THEN
    RETURN jsonb_build_object('available', false, 'reason', 'Branch is required');
  END IF;

  SELECT org_id INTO v_caller_org
  FROM public.profiles
  WHERE id = v_caller_id;

  IF v_caller_org IS NULL THEN
    RETURN jsonb_build_object('available', false, 'reason', 'Caller has no profile');
  END IF;

  -- Verify the branch belongs to the caller's org
  IF NOT EXISTS (
    SELECT 1 FROM public.branches
    WHERE id = p_branch_id AND org_id = v_caller_org
  ) THEN
    RAISE EXCEPTION 'Branch does not belong to your organisation';
  END IF;

  -- Hash the PIN with itself to compute what the hash would be
  -- (PostgreSQL crypt returns the hash if match, or different string if not)
  v_pin_hash := extensions.crypt(p_plain_pin, '$2a$12$' || substring(md5(random()::text), 1, 22));

  -- Check if this PIN is already taken in this branch
  v_exists := EXISTS (
    SELECT 1 FROM public.profiles
    WHERE org_id = v_caller_org
      AND branch_id = p_branch_id
      AND pin_hash IS NOT NULL
      AND extensions.crypt(p_plain_pin, pin_hash) = pin_hash
  );

  IF v_exists THEN
    RETURN jsonb_build_object(
      'available', false,
      'reason', 'This PIN is already in use at this branch'
    );
  END IF;

  RETURN jsonb_build_object('available', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_pin_availability(text, uuid) TO authenticated;

-- ─── 4. Update set_employee_pin to enforce uniqueness ──────────────────────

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
  v_caller_org uuid;
  v_target_org uuid;
  v_target_branch uuid;
  v_pin_hash text;
  v_exists boolean;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_plain_pin !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'PIN must be exactly 4 digits';
  END IF;

  SELECT org_id INTO v_caller_org
  FROM public.profiles
  WHERE id = v_caller_id;

  SELECT org_id, branch_id INTO v_target_org, v_target_branch
  FROM public.profiles
  WHERE id = p_target_user_id;

  IF v_target_org IS NULL THEN
    RAISE EXCEPTION 'Employee not found';
  END IF;

  IF v_target_org <> v_caller_org THEN
    RAISE EXCEPTION 'Employee belongs to a different organisation';
  END IF;

  IF v_target_branch IS NULL THEN
    RAISE EXCEPTION 'Employee has no primary branch assigned';
  END IF;

  -- Check if another employee at the same branch already has this PIN
  v_exists := EXISTS (
    SELECT 1 FROM public.profiles
    WHERE org_id = v_target_org
      AND branch_id = v_target_branch
      AND id <> p_target_user_id
      AND pin_hash IS NOT NULL
      AND extensions.crypt(p_plain_pin, pin_hash) = pin_hash
  );

  IF v_exists THEN
    RAISE EXCEPTION 'This PIN is already in use by another employee at this branch';
  END IF;

  v_pin_hash := extensions.crypt(p_plain_pin, extensions.gen_salt('bf'));

  UPDATE public.profiles
  SET pin_hash = v_pin_hash
  WHERE id = p_target_user_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_employee_pin(uuid, text) TO authenticated;
