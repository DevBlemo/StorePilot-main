-- ============================================================================
-- STOREPILOT — Server-side active-cashier tracking
-- ─────────────────────────────────────────────────────────────────────────────
-- Before this migration, the "active cashier at the till" lived only in
-- client-side Zustand state. The auth session belonged to the device-owner
-- (typically a Manager/Owner) and the dashboard's server-side guards saw
-- their role — so a cashier punching in via PIN, then typing /overview into
-- the URL, would be served the manager's dashboard.
--
-- This migration moves the active-cashier identity into the database so
-- the dashboard guards can compute permissions from the role that's actually
-- using the device, regardless of which Supabase session unlocked it.
--
--   1. pos_device_sessions(user_id, active_cashier_id) — one row per
--      device-owner. user_id is the supabase auth user that owns the
--      tablet; active_cashier_id is whoever last punched in.
--   2. set_active_cashier(cashier_id) — called after a successful PIN
--      verify. Validates the cashier is in the caller's org.
--   3. clear_active_cashier() — called on Switch Cashier and Sign Out.
--
-- The "device" here is the supabase user, not a hardware identifier — two
-- physical tablets logged into the same manager account share state. That's
-- a known limitation; per-device keying can be added later by introducing
-- a device_id cookie if multi-tablet-same-account becomes a real pattern.
-- ============================================================================

CREATE TABLE public.pos_device_sessions (
  user_id           uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  active_cashier_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.pos_device_sessions IS
  'Tracks which cashier is currently punched in on each device-owner''s session. The dashboard layout queries this to apply the active cashier''s permissions on every request.';

ALTER TABLE public.pos_device_sessions ENABLE ROW LEVEL SECURITY;

-- Self-only access. The DB layer is the source of truth — never let one
-- user read or modify another's device session.
CREATE POLICY pds_self_select ON public.pos_device_sessions
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY pds_self_modify ON public.pos_device_sessions
  FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pos_device_sessions TO authenticated;

-- ─── RPC: set_active_cashier ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.set_active_cashier(p_cashier_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id    uuid := auth.uid();
  v_user_org   uuid;
  v_cashier_org uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT org_id INTO v_user_org FROM public.profiles WHERE id = v_user_id;
  IF v_user_org IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile';
  END IF;

  SELECT org_id INTO v_cashier_org FROM public.profiles WHERE id = p_cashier_id;
  IF v_cashier_org IS NULL THEN
    RAISE EXCEPTION 'Cashier not found';
  END IF;

  IF v_cashier_org <> v_user_org THEN
    RAISE EXCEPTION 'Cashier belongs to a different organisation';
  END IF;

  INSERT INTO public.pos_device_sessions (user_id, active_cashier_id, updated_at)
  VALUES (v_user_id, p_cashier_id, now())
  ON CONFLICT (user_id) DO UPDATE
    SET active_cashier_id = EXCLUDED.active_cashier_id,
        updated_at = now();

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_active_cashier(uuid) TO authenticated;

-- ─── RPC: clear_active_cashier ──────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.clear_active_cashier()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  DELETE FROM public.pos_device_sessions WHERE user_id = v_user_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.clear_active_cashier() TO authenticated;
