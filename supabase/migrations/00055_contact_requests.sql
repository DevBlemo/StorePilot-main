-- ============================================================================
-- STOREPILOT — Sales Contact Requests
-- ─────────────────────────────────────────────────────────────────────────────
-- Captures "Talk to sales" submissions from the marketing site. The
-- /contact page POSTs here via a server action; platform admins triage
-- requests from a list page (built later) or via direct DB access.
--
-- Anonymous inserts are explicitly allowed — visitors don't have a session.
-- Reads are platform-admin only. Each row carries the URL context
-- (topic, plan code) so the team knows which plan the prospect was looking
-- at when they clicked "Talk to sales".
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.contact_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  business_name text,
  phone text,
  message text NOT NULL,
  -- Context from the URL when the form was opened: which CTA brought them
  -- here. Useful for routing inbound to the right sales rep.
  topic text,
  plan_code text,
  -- Lightweight processing state. The admin triage view will move requests
  -- through new → contacted → closed.
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'closed', 'spam')),
  -- Captured server-side for spam triage. Stored loosely as text; the
  -- format is best-effort.
  user_agent text,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contact_requests_status_created
  ON public.contact_requests(status, created_at DESC);

COMMENT ON TABLE public.contact_requests IS
  'Inbound sales/contact form submissions from the marketing site. Anon insert allowed; reads gated to platform admins.';

DROP TRIGGER IF EXISTS trg_contact_requests_updated_at ON public.contact_requests;
CREATE TRIGGER trg_contact_requests_updated_at
  BEFORE UPDATE ON public.contact_requests
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.contact_requests ENABLE ROW LEVEL SECURITY;

-- Anonymous visitors can INSERT (the public contact form). No SELECT for
-- anon — they have nothing to read. Once submitted, only platform admins
-- see the row.
DROP POLICY IF EXISTS contact_requests_anon_insert ON public.contact_requests;
CREATE POLICY contact_requests_anon_insert ON public.contact_requests
  FOR INSERT TO anon
  WITH CHECK (true);

DROP POLICY IF EXISTS contact_requests_authenticated_insert ON public.contact_requests;
CREATE POLICY contact_requests_authenticated_insert ON public.contact_requests
  FOR INSERT TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS contact_requests_admin_read ON public.contact_requests;
CREATE POLICY contact_requests_admin_read ON public.contact_requests
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

DROP POLICY IF EXISTS contact_requests_admin_write ON public.contact_requests;
CREATE POLICY contact_requests_admin_write ON public.contact_requests
  FOR UPDATE TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());
