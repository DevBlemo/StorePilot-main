-- ============================================================================
-- STOREPILOT — Auth Hook Permissions (Phase 1)
-- ─────────────────────────────────────────────────────────────────────────────
-- Fixes: "Error running hook URI: pg-functions://postgres/public/custom_access_token_hook"
--
-- Supabase Auth runs JWT hooks under the `supabase_auth_admin` role, NOT
-- as `postgres`. By default that role has NO access to objects in the
-- `public` schema. We must explicitly grant:
--
--   1. USAGE on the schema (so it can "see" public)
--   2. EXECUTE on the hook function itself
--   3. SELECT on the `profiles` table (the function reads from it)
--   4. A bypass-RLS policy for the same role on `profiles`
--
-- We also REVOKE execute from regular roles so users can't call the hook
-- directly (it's only meant to be invoked by the auth system).
-- ============================================================================

-- 1. Schema usage
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;

-- 2. Function execute permission (auth admin only)
GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb)
  TO supabase_auth_admin;

-- Revoke from everyone else — this hook should never be called directly
REVOKE EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb)
  FROM authenticated, anon, public;

-- 3. Allow auth admin to read profiles (needed by the hook body)
GRANT SELECT ON TABLE public.profiles TO supabase_auth_admin;

-- 4. Bypass-RLS policy for auth admin on profiles
-- Without this, even with SELECT grant, RLS would block the read because
-- the auth admin role has no JWT (so get_tenant_id() returns NULL).
CREATE POLICY "Auth admin can read profiles for JWT hook"
  ON public.profiles
  AS PERMISSIVE
  FOR SELECT
  TO supabase_auth_admin
  USING (true);
