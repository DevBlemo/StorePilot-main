-- ============================================================================
-- STOREPILOT — Fix JWT Helper Functions (Phase 1)
-- ─────────────────────────────────────────────────────────────────────────────
-- Bug fix: get_tenant_id() and get_user_role() were reading the wrong JWT path.
--
-- The custom_access_token_hook adds `tenant_id` and `role` INSIDE the claims
-- object. The auth service then uses that claims object AS the JWT payload —
-- so in the issued JWT, `tenant_id` lives at the top level, not nested under
-- a "claims" key.
--
-- Wrong:   auth.jwt()->'claims'->>'tenant_id'   (returns NULL, breaks RLS)
-- Right:   auth.jwt()->>'tenant_id'             (correct top-level read)
--
-- Symptom this was causing:
--   * Sign-in succeeds (auth handles its own state)
--   * But every RLS-protected query returns 0 rows because get_tenant_id()
--     returns NULL, so policies like `org_id = get_tenant_id()` never match.
--   * The dashboard layout can't load the user's profile → signs them out
--     → infinite redirect loop between /overview and /login.
--
-- Note: CREATE OR REPLACE only works if the function signature is unchanged.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_tenant_id()
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT (auth.jwt()->>'tenant_id')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT auth.jwt()->>'role';
$$;
