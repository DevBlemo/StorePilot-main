-- ─────────────────────────────────────────────────────────────────────────────
-- Restrict branches & organisations mutations to org admins
-- ─────────────────────────────────────────────────────────────────────────────
-- The original RLS only checked tenant isolation — any authenticated user
-- in the org could INSERT/UPDATE/DELETE branches and UPDATE the organisation
-- row. This migration tightens those policies so only users with an
-- admin/manager/super_admin role can mutate.
--
-- SELECT stays open to every tenant member so cashiers can still see
-- their branch in the header, their org name in the profile dropdown, etc.

-- ─── Helper: is_org_admin() ──────────────────────────────────────────────────
-- Reusable role gate for RLS. STABLE so PG can optimise; reads the JWT claim
-- that already drives get_tenant_id() and get_user_role().

CREATE OR REPLACE FUNCTION public.is_org_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(public.get_user_role() IN ('admin', 'manager', 'super_admin'), false);
$$;

COMMENT ON FUNCTION public.is_org_admin() IS
  'True when the current user''s role is admin, manager, or super_admin. Used by RLS to gate destructive actions.';

-- ─── Branches ────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS branch_insert ON public.branches;
DROP POLICY IF EXISTS branch_update ON public.branches;
DROP POLICY IF EXISTS branch_delete ON public.branches;

CREATE POLICY branch_insert_admin ON public.branches
  FOR INSERT
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND public.is_org_admin()
  );

CREATE POLICY branch_update_admin ON public.branches
  FOR UPDATE
  USING (
    org_id = public.get_tenant_id()
    AND public.is_org_admin()
  )
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND public.is_org_admin()
  );

CREATE POLICY branch_delete_admin ON public.branches
  FOR DELETE
  USING (
    org_id = public.get_tenant_id()
    AND public.is_org_admin()
  );

-- Existing branch_select policy (SELECT by any tenant member) is preserved.

-- ─── Organisations ───────────────────────────────────────────────────────────

DROP POLICY IF EXISTS org_update ON public.organisations;

CREATE POLICY org_update_admin ON public.organisations
  FOR UPDATE
  USING (
    id = public.get_tenant_id()
    AND public.is_org_admin()
  )
  WITH CHECK (
    id = public.get_tenant_id()
    AND public.is_org_admin()
  );

-- Existing org_select policy (SELECT by any tenant member) is preserved.
