-- ─────────────────────────────────────────────────────────────────────────
-- Contact request triage lifecycle.
--
-- The table shipped with new → contacted → closed → spam, which cannot
-- express the distinction the inbox actually needs: whether anyone has *seen*
-- a message is different from whether anyone has *answered* it. Without a
-- read state, an unread counter can only ever mean "not yet closed", so the
-- badge stays lit on messages that were read and are simply waiting on the
-- customer, and stops meaning anything.
--
--   new       — arrived, nobody has opened it. This is what the badge counts.
--   read      — opened by an admin, not yet answered.
--   responded — a reply has gone out; waiting on them.
--   resolved  — finished.
--   spam      — not a real enquiry.
--
-- The old values are kept in the constraint and migrated across, so nothing
-- breaks if a row still holds one.
-- ─────────────────────────────────────────────────────────────────────────

ALTER TABLE public.contact_requests
  DROP CONSTRAINT IF EXISTS contact_requests_status_check;

ALTER TABLE public.contact_requests
  ADD CONSTRAINT contact_requests_status_check
  CHECK (status IN ('new', 'read', 'responded', 'resolved', 'spam',
                    -- Retained so existing rows stay valid; the UI writes
                    -- only the five above.
                    'contacted', 'closed'));

-- Timestamps rather than a single updated_at, so the inbox can show how long
-- a message waited to be seen and how long it then waited for an answer —
-- the two numbers a support queue is actually judged on.
ALTER TABLE public.contact_requests
  ADD COLUMN IF NOT EXISTS read_at      timestamptz,
  ADD COLUMN IF NOT EXISTS responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolved_at  timestamptz,
  ADD COLUMN IF NOT EXISTS handled_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS admin_notes  text;

-- Carry legacy rows onto the new vocabulary.
UPDATE public.contact_requests SET status = 'responded' WHERE status = 'contacted';
UPDATE public.contact_requests SET status = 'resolved'  WHERE status = 'closed';

-- The inbox lists by status and recency, and the badge counts 'new'.
CREATE INDEX IF NOT EXISTS idx_contact_requests_status_created
  ON public.contact_requests (status, created_at DESC);

-- ─────────────────────────────────────────────────────────────────────────
-- Status transitions, audited.
--
-- A function rather than a direct UPDATE from the app: moving a customer
-- enquiry through triage is an admin action on customer data, and it belongs
-- in platform_audit alongside every other one. Doing it here also keeps the
-- timestamps honest — they are set from the transition, not sent by a client
-- that could claim a message was read last week.
-- ─────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.admin_set_contact_status(
  p_id     uuid,
  p_status text,
  p_notes  text DEFAULT NULL
)
RETURNS public.contact_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before public.contact_requests;
  v_after  public.contact_requests;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'admin_set_contact_status: not a platform admin'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('new', 'read', 'responded', 'resolved', 'spam') THEN
    RAISE EXCEPTION 'admin_set_contact_status: unknown status %', p_status
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM public.contact_requests WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admin_set_contact_status: no such request' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.contact_requests
  SET status       = p_status,
      admin_notes  = COALESCE(p_notes, admin_notes),
      handled_by   = auth.uid(),
      -- Each stamp is set the first time its state is reached and then left
      -- alone: re-opening a resolved enquiry should not erase the fact that
      -- it was answered on the day it was.
      read_at      = COALESCE(read_at,
                       CASE WHEN p_status IN ('read','responded','resolved') THEN now() END),
      responded_at = COALESCE(responded_at,
                       CASE WHEN p_status IN ('responded','resolved') THEN now() END),
      resolved_at  = CASE WHEN p_status = 'resolved' THEN COALESCE(resolved_at, now())
                          ELSE resolved_at END,
      updated_at   = now()
  WHERE id = p_id
  RETURNING * INTO v_after;

  -- Named arguments: this helper takes eleven parameters and the jsonb
  -- before/after sit in the middle of them, so positional calls are one
  -- edit away from silently passing a reason string into a jsonb column.
  PERFORM public.record_platform_audit(
    p_entity_type := 'contact_request',
    p_entity_id   := p_id::text,
    p_action      := 'status_change',
    p_before      := jsonb_build_object('status', v_before.status),
    p_after       := jsonb_build_object('status', v_after.status,
                                        'notes',  v_after.admin_notes),
    p_reason      := format('%s → %s', v_before.status, p_status)
  );

  RETURN v_after;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_contact_status(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_contact_status(uuid, text, text) TO authenticated;

COMMENT ON FUNCTION public.admin_set_contact_status(uuid, text, text) IS
  'Move a contact request through triage. Platform-admin only; stamps the '
  'lifecycle timestamps server-side and records the transition in platform_audit.';
