-- ============================================================================
-- STOREPILOT — Fix JWT role claim name (Phase 1)
-- ─────────────────────────────────────────────────────────────────────────────
-- Bug: The custom_access_token_hook was setting `role` in the JWT claims.
-- `role` is a RESERVED claim in Supabase — it determines the PostgreSQL
-- role used for queries (authenticated, anon, service_role). Overwriting
-- it with "admin" causes: ERROR: role "admin" does not exist
--
-- Fix: rename the claim to `user_role` so it doesn't collide with the
-- reserved `role` claim. Update the helper function to match.
-- ============================================================================

-- 1. Fix the hook to use `user_role` instead of `role`
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
  claims jsonb;
  profile_record RECORD;
BEGIN
  SELECT org_id, role INTO profile_record
  FROM public.profiles
  WHERE id = (event->>'user_id')::uuid;

  IF profile_record IS NOT NULL THEN
    claims := coalesce(event->'claims', '{}'::jsonb);
    claims := jsonb_set(claims, '{tenant_id}', to_jsonb(profile_record.org_id));
    claims := jsonb_set(claims, '{user_role}', to_jsonb(profile_record.role::text));
    event := jsonb_set(event, '{claims}', claims);
  END IF;

  RETURN event;
END;
$$;

-- 2. Fix the helper function to read `user_role`
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT auth.jwt()->>'user_role';
$$;
