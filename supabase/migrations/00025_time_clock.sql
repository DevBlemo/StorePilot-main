-- ============================================================================
-- STOREPILOT — Employee time clock
-- ─────────────────────────────────────────────────────────────────────────────
-- Distinct from `shifts`: a *shift* is a cash-handling drawer session for a
-- cashier; a *time clock entry* is the wage-worthy interval an employee was
-- on the clock — used for payroll/HR, not for cash variance.
--
-- Workflow:
--   * employees punch IN/OUT through the POS (PIN-gated) or via a manager
--     correcting a missed punch from back-office.
--   * an open entry has clocked_out_at = NULL.
--   * `total_minutes` is GENERATED AS the closed delta to keep aggregations
--     on the DB side without per-row code drift.
--   * managers can correct via a dedicated RPC; the original timestamps are
--     preserved in the audit log via the universal trigger.
-- ============================================================================

CREATE TABLE public.time_clock_entries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid REFERENCES public.branches(id),
  employee_id     uuid NOT NULL REFERENCES public.profiles(id),
  clocked_in_at   timestamptz NOT NULL DEFAULT now(),
  clocked_out_at  timestamptz,
  /** Computed minutes when both timestamps are set; NULL when still on the clock. */
  total_minutes   integer GENERATED ALWAYS AS (
    CASE WHEN clocked_out_at IS NOT NULL
      THEN GREATEST(0, EXTRACT(EPOCH FROM (clocked_out_at - clocked_in_at))::int / 60)
      ELSE NULL
    END
  ) STORED,
  /** True when the entry was created or modified via a manager correction RPC. */
  is_manual       boolean NOT NULL DEFAULT false,
  manual_by       uuid REFERENCES public.profiles(id),
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_time_clock_org ON public.time_clock_entries(org_id);
CREATE INDEX idx_time_clock_employee ON public.time_clock_entries(employee_id, clocked_in_at DESC);
CREATE INDEX idx_time_clock_open
  ON public.time_clock_entries(employee_id) WHERE clocked_out_at IS NULL;

-- A given employee can have at most one open entry at a time.
CREATE UNIQUE INDEX uk_time_clock_one_open_per_employee
  ON public.time_clock_entries(employee_id)
  WHERE clocked_out_at IS NULL;

ALTER TABLE public.time_clock_entries ENABLE ROW LEVEL SECURITY;

-- Tenant gate; every employee in the org can read their own + admin reads all.
CREATE POLICY time_clock_select ON public.time_clock_entries
  FOR SELECT
  USING (
    org_id = public.get_tenant_id()
    AND (employee_id = auth.uid() OR public.is_org_admin())
  );

CREATE POLICY time_clock_insert ON public.time_clock_entries
  FOR INSERT
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND (employee_id = auth.uid() OR public.is_org_admin())
  );

CREATE POLICY time_clock_update ON public.time_clock_entries
  FOR UPDATE
  USING (
    org_id = public.get_tenant_id()
    AND (employee_id = auth.uid() OR public.is_org_admin())
  );

CREATE POLICY time_clock_delete ON public.time_clock_entries
  FOR DELETE
  USING (
    org_id = public.get_tenant_id()
    AND public.is_org_admin()
  );

DROP TRIGGER IF EXISTS audit_log_trigger ON public.time_clock_entries;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.time_clock_entries
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

-- ─── RPC: clock_in ─────────────────────────────────────────────────────────
-- Idempotent — if the employee already has an open entry, returns it.

CREATE OR REPLACE FUNCTION public.clock_in(
  p_employee_id uuid,
  p_branch_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_caller_role text;
  v_emp_org uuid;
  v_emp_branch uuid;
  v_existing uuid;
  v_new_id uuid;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id, role INTO v_caller_org, v_caller_role
  FROM public.profiles WHERE id = v_caller;
  IF v_caller_org IS NULL THEN RAISE EXCEPTION 'Caller has no profile'; END IF;

  SELECT org_id, branch_id INTO v_emp_org, v_emp_branch
  FROM public.profiles WHERE id = p_employee_id;
  IF v_emp_org IS NULL THEN RAISE EXCEPTION 'Employee not found'; END IF;
  IF v_emp_org <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;

  -- Allow a user to clock themselves; admins/managers can clock anyone.
  IF v_caller <> p_employee_id
     AND COALESCE(v_caller_role, '') NOT IN ('owner', 'admin', 'manager', 'super_admin') THEN
    RAISE EXCEPTION 'You may only clock yourself in';
  END IF;

  SELECT id INTO v_existing
  FROM public.time_clock_entries
  WHERE employee_id = p_employee_id AND clocked_out_at IS NULL
  LIMIT 1;

  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('entry_id', v_existing, 'reused', true);
  END IF;

  INSERT INTO public.time_clock_entries (
    org_id, branch_id, employee_id, clocked_in_at, notes
  ) VALUES (
    v_caller_org, COALESCE(p_branch_id, v_emp_branch), p_employee_id, now(), p_notes
  )
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object('entry_id', v_new_id, 'reused', false);
END;
$$;

GRANT EXECUTE ON FUNCTION public.clock_in(uuid, uuid, text) TO authenticated;

-- ─── RPC: clock_out ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.clock_out(
  p_employee_id uuid,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_caller_role text;
  v_emp_org uuid;
  v_open uuid;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id, role INTO v_caller_org, v_caller_role
  FROM public.profiles WHERE id = v_caller;
  IF v_caller_org IS NULL THEN RAISE EXCEPTION 'Caller has no profile'; END IF;

  SELECT org_id INTO v_emp_org FROM public.profiles WHERE id = p_employee_id;
  IF v_emp_org IS NULL THEN RAISE EXCEPTION 'Employee not found'; END IF;
  IF v_emp_org <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;

  IF v_caller <> p_employee_id
     AND COALESCE(v_caller_role, '') NOT IN ('owner', 'admin', 'manager', 'super_admin') THEN
    RAISE EXCEPTION 'You may only clock yourself out';
  END IF;

  SELECT id INTO v_open
  FROM public.time_clock_entries
  WHERE employee_id = p_employee_id AND clocked_out_at IS NULL
  ORDER BY clocked_in_at DESC
  LIMIT 1;

  IF v_open IS NULL THEN
    RAISE EXCEPTION 'No open time-clock entry for this employee';
  END IF;

  UPDATE public.time_clock_entries
  SET clocked_out_at = now(),
      notes = COALESCE(p_notes, notes),
      updated_at = now()
  WHERE id = v_open;

  RETURN jsonb_build_object('entry_id', v_open, 'closed', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.clock_out(uuid, text) TO authenticated;

-- ─── RPC: correct_time_clock_entry — manager correction ───────────────────

CREATE OR REPLACE FUNCTION public.correct_time_clock_entry(
  p_entry_id uuid,
  p_clocked_in_at timestamptz,
  p_clocked_out_at timestamptz,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_caller_role text;
  v_entry record;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id, role INTO v_caller_org, v_caller_role
  FROM public.profiles WHERE id = v_caller;

  IF COALESCE(v_caller_role, '') NOT IN ('owner', 'admin', 'manager', 'super_admin') THEN
    RAISE EXCEPTION 'Only an org admin can correct time-clock entries';
  END IF;

  SELECT * INTO v_entry FROM public.time_clock_entries WHERE id = p_entry_id;
  IF v_entry.id IS NULL THEN RAISE EXCEPTION 'Entry not found'; END IF;
  IF v_entry.org_id <> v_caller_org THEN RAISE EXCEPTION 'Cross-tenant'; END IF;

  IF p_clocked_in_at IS NULL THEN
    RAISE EXCEPTION 'clocked_in_at is required';
  END IF;
  IF p_clocked_out_at IS NOT NULL AND p_clocked_out_at <= p_clocked_in_at THEN
    RAISE EXCEPTION 'clocked_out_at must be after clocked_in_at';
  END IF;

  UPDATE public.time_clock_entries
  SET clocked_in_at = p_clocked_in_at,
      clocked_out_at = p_clocked_out_at,
      is_manual = true,
      manual_by = v_caller,
      notes = COALESCE(p_notes, notes),
      updated_at = now()
  WHERE id = p_entry_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.correct_time_clock_entry(uuid, timestamptz, timestamptz, text) TO authenticated;
