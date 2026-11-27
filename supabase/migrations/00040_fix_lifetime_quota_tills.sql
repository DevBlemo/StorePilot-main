-- ============================================================================
-- STOREPILOT — Fix tills.count lifetime quota counter
-- ─────────────────────────────────────────────────────────────────────────────
-- The 00039 version of count_lifetime_quota filtered pos_device_sessions
-- by org_id, but that table doesn't carry org_id directly (see 00016 —
-- columns are user_id / active_cashier_id / updated_at). Resolving any
-- capability against a real branch therefore hit
--   "column \"org_id\" does not exist"
-- as soon as the tills.count branch of the CASE was visited.
--
-- Fix: join through profiles (which IS org-scoped) to scope tills to the
-- correct org. Pure CREATE OR REPLACE — no schema change, just rewires
-- the function body.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.count_lifetime_quota(
  p_org_id uuid,
  p_capability_key text
) RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count bigint;
BEGIN
  CASE p_capability_key
    WHEN 'branches.count' THEN
      SELECT count(*) INTO v_count
      FROM public.branches
      WHERE org_id = p_org_id AND is_active = true;
    WHEN 'staff.active' THEN
      SELECT count(*) INTO v_count
      FROM public.profiles
      WHERE org_id = p_org_id AND is_active = true;
    WHEN 'products.count' THEN
      SELECT count(*) INTO v_count
      FROM public.products
      WHERE org_id = p_org_id AND is_active = true;
    WHEN 'tills.count' THEN
      -- pos_device_sessions has no org_id; the device-owner's user_id is
      -- a profile, which IS org-scoped. Count distinct device-owners
      -- for this org until we introduce a dedicated tills/devices table.
      SELECT count(DISTINCT pds.user_id) INTO v_count
      FROM public.pos_device_sessions pds
      JOIN public.profiles p ON p.id = pds.user_id
      WHERE p.org_id = p_org_id;
    ELSE
      RETURN 0;
  END CASE;

  RETURN COALESCE(v_count, 0);
END;
$$;
