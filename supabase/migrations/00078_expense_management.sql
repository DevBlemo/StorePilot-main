-- ============================================================================
-- STOREPILOT — Expense Management (operating expenses, budgets, recurring)
-- ─────────────────────────────────────────────────────────────────────────────
-- Adds the money-OUT side of the books. Until now the schema only recorded
-- money in (orders/payments) and stock acquisition (purchase_orders). This
-- migration introduces:
--
--   expense_categories  — per-org operating-expense categories (seeded set +
--                         custom). Operating expenses ONLY: inventory
--                         purchases stay in purchase_orders and are costed
--                         through products.cost_price, so nothing here is
--                         ever double-counted as COGS.
--   expenses            — the expense ledger. Financial records are never
--                         hard-deleted: no DELETE grant; rows are cancelled
--                         (status + audit columns) instead.
--   recurring_expenses  — templates (rent, internet, salaries…). They never
--                         auto-post; record_recurring_expense() creates the
--                         real expense explicitly and atomically advances
--                         next_due_date.
--   expense_budgets     — spending limits per org/branch/category + period.
--
-- Status model (single column, no separate approval table):
--   pending → approved | rejected ; any non-terminal row can be cancelled.
--   Creators with approve_expenses record straight to 'approved'.
--
-- Permission model: four new back-office permission keys —
--   view_expenses, manage_expenses, approve_expenses, manage_expense_budgets
-- mirrored in src/lib/auth/permissions.ts (BUILT_IN_DEFAULTS). Because
-- resolvePermissions() prefers custom_roles rows over the TS defaults (the
-- 00067 lesson), this migration both backfills existing custom_roles AND
-- recreates complete_signup() with the new keys, so neither existing nor
-- future orgs regress.
--
-- has_bo_permission(): first DB-side mirror of resolvePermissions(), used in
-- RLS so approval status can't be forged with a direct PostgREST call
-- (a crafted INSERT with status='approved' from a role without
-- approve_expenses is rejected by WITH CHECK, not just by the app layer).
--
-- Analytics: SECURITY INVOKER report RPCs in the 00068 style. Divergence
-- from 00068 documented here: expenses are day-granular (expense_date date,
-- the business day the money was spent, distinct from created_at), so date
-- ranges are INCLUSIVE on both ends (>= p_from AND <= p_to), matching the
-- YYYY-MM-DD from/to strings the DateRangePicker already produces.
-- Analytics count status='approved' rows only; pending is reported
-- separately; rejected/cancelled never count.
--
-- Storage: private "receipts" bucket (NOT public-read like the other three
-- buckets — receipts are financial documents). Reads require auth and are
-- gated to the tenant folder; the app renders them via signed URLs.
--
-- Payment methods: reuses public.payment_method, extended with 'cheque' and
-- 'other' (ADD VALUE IF NOT EXISTS; not referenced elsewhere in this
-- migration so the same-transaction enum rule is respected). POS surfaces
-- are unaffected: they render from settings.payment_methods_enabled, which
-- never contains the new values.
-- ============================================================================

-- ─── ENUM EXTENSION ─────────────────────────────────────────────────────────

ALTER TYPE public.payment_method ADD VALUE IF NOT EXISTS 'cheque';
ALTER TYPE public.payment_method ADD VALUE IF NOT EXISTS 'other';

-- ─── PERMISSION HELPER ──────────────────────────────────────────────────────
-- DB-side mirror of resolvePermissions() in src/lib/auth/permissions.ts:
-- the org's custom_roles row wins; otherwise fall back to the built-in
-- defaults. Keep the fallback arrays in sync with BUILT_IN_DEFAULTS.
-- SECURITY DEFINER so the custom_roles read can never recurse through RLS.

CREATE OR REPLACE FUNCTION public.has_bo_permission(p_perm text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role  text;
  v_perms jsonb;
BEGIN
  v_role := public.get_user_role();
  IF v_role IS NULL THEN RETURN false; END IF;

  SELECT permissions INTO v_perms
  FROM public.custom_roles
  WHERE org_id = public.get_tenant_id()
    AND lower(name) = lower(v_role)
  LIMIT 1;

  IF v_perms IS NOT NULL THEN
    RETURN COALESCE((v_perms->>'back_office_enabled')::boolean, false)
       AND COALESCE(v_perms->'back_office' ? p_perm, false);
  END IF;

  -- Built-in fallbacks (roles with no custom_roles row, e.g. 'accountant').
  RETURN CASE lower(v_role)
    WHEN 'owner' THEN p_perm = ANY (ARRAY[
      'view_sales_reports','cancel_receipts','bo_manage_items','bo_view_cost',
      'manage_employees','manage_customers','manage_features','manage_billing',
      'manage_payment_types','manage_loyalty','manage_taxes','manage_pos_devices',
      'manage_invoices',
      'view_expenses','manage_expenses','approve_expenses','manage_expense_budgets'])
    WHEN 'super_admin' THEN p_perm = ANY (ARRAY[
      'view_sales_reports','cancel_receipts','bo_manage_items','bo_view_cost',
      'manage_employees','manage_customers','manage_features','manage_billing',
      'manage_payment_types','manage_loyalty','manage_taxes','manage_pos_devices',
      'manage_invoices',
      'view_expenses','manage_expenses','approve_expenses','manage_expense_budgets'])
    WHEN 'admin' THEN p_perm = ANY (ARRAY[
      'view_sales_reports','cancel_receipts','bo_manage_items','bo_view_cost',
      'manage_employees','manage_customers','manage_features',
      'manage_payment_types','manage_loyalty','manage_taxes','manage_pos_devices',
      'manage_invoices',
      'view_expenses','manage_expenses','approve_expenses','manage_expense_budgets'])
    WHEN 'administrator' THEN p_perm = ANY (ARRAY[
      'view_sales_reports','cancel_receipts','bo_manage_items','bo_view_cost',
      'manage_employees','manage_customers','manage_features',
      'manage_payment_types','manage_loyalty','manage_taxes','manage_pos_devices',
      'manage_invoices',
      'view_expenses','manage_expenses','approve_expenses','manage_expense_budgets'])
    WHEN 'manager' THEN p_perm = ANY (ARRAY[
      'view_sales_reports','cancel_receipts','bo_manage_items','bo_view_cost',
      'manage_employees','manage_invoices',
      'view_expenses','manage_expenses','approve_expenses'])
    WHEN 'accountant' THEN p_perm = ANY (ARRAY[
      'view_sales_reports','bo_view_cost','manage_invoices',
      'view_expenses','manage_expenses','approve_expenses','manage_expense_budgets'])
    ELSE false
  END;
END;
$$;

COMMENT ON FUNCTION public.has_bo_permission(text) IS
  'DB-side mirror of resolvePermissions() — custom_roles row wins, then built-in defaults. Keep in sync with src/lib/auth/permissions.ts.';

REVOKE ALL ON FUNCTION public.has_bo_permission(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_bo_permission(text) TO authenticated;

-- ─── EXPENSE CATEGORIES ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.expense_categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  description text,
  is_system   boolean NOT NULL DEFAULT false,
  is_active   boolean NOT NULL DEFAULT true,
  sort_order  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.expense_categories IS
  'Operating-expense categories (per org). is_system marks the seeded set — deactivate, never delete. Inventory purchases are NOT expenses: they live in purchase_orders.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_expense_categories_org_name
  ON public.expense_categories (org_id, lower(name));

CREATE INDEX IF NOT EXISTS idx_expense_categories_org
  ON public.expense_categories (org_id, is_active, sort_order);

DROP TRIGGER IF EXISTS set_updated_at ON public.expense_categories;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.expense_categories
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS expense_categories_select ON public.expense_categories;
CREATE POLICY expense_categories_select ON public.expense_categories
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id());

DROP POLICY IF EXISTS expense_categories_insert ON public.expense_categories;
CREATE POLICY expense_categories_insert ON public.expense_categories
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_tenant_id()
              AND public.has_bo_permission('manage_expense_budgets'));

DROP POLICY IF EXISTS expense_categories_update ON public.expense_categories;
CREATE POLICY expense_categories_update ON public.expense_categories
  FOR UPDATE TO authenticated
  USING (org_id = public.get_tenant_id()
         AND public.has_bo_permission('manage_expense_budgets'))
  WITH CHECK (org_id = public.get_tenant_id());

-- DELETE is allowed only for unused categories: expenses.category_id is
-- ON DELETE RESTRICT, so a category with financial history cannot be removed.
DROP POLICY IF EXISTS expense_categories_delete ON public.expense_categories;
CREATE POLICY expense_categories_delete ON public.expense_categories
  FOR DELETE TO authenticated
  USING (org_id = public.get_tenant_id()
         AND public.has_bo_permission('manage_expense_budgets')
         AND is_system = false);

DROP POLICY IF EXISTS expense_categories_platform_admin_read ON public.expense_categories;
CREATE POLICY expense_categories_platform_admin_read ON public.expense_categories
  FOR SELECT TO authenticated USING (public.is_platform_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.expense_categories TO authenticated;

-- ─── RECURRING EXPENSE TEMPLATES ────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.recurring_expenses (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id      uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  category_id    uuid NOT NULL REFERENCES public.expense_categories(id) ON DELETE RESTRICT,
  name           text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  amount         numeric(12,2) NOT NULL CHECK (amount > 0),
  payment_method public.payment_method NOT NULL DEFAULT 'cash',
  vendor_name    text,
  frequency      text NOT NULL CHECK (frequency IN ('weekly','monthly','quarterly','yearly')),
  start_date     date NOT NULL,
  end_date       date CHECK (end_date IS NULL OR end_date >= start_date),
  next_due_date  date NOT NULL,
  is_active      boolean NOT NULL DEFAULT true,
  notes          text,
  last_recorded_at timestamptz,
  created_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.recurring_expenses IS
  'Templates only — they never auto-post. record_recurring_expense() creates the real expense row explicitly and advances next_due_date atomically.';

CREATE INDEX IF NOT EXISTS idx_recurring_expenses_org_due
  ON public.recurring_expenses (org_id, is_active, next_due_date);

DROP TRIGGER IF EXISTS set_updated_at ON public.recurring_expenses;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.recurring_expenses
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.recurring_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS recurring_expenses_select ON public.recurring_expenses;
CREATE POLICY recurring_expenses_select ON public.recurring_expenses
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id());

DROP POLICY IF EXISTS recurring_expenses_write ON public.recurring_expenses;
CREATE POLICY recurring_expenses_write ON public.recurring_expenses
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_tenant_id()
              AND public.has_bo_permission('manage_expenses'));

DROP POLICY IF EXISTS recurring_expenses_update ON public.recurring_expenses;
CREATE POLICY recurring_expenses_update ON public.recurring_expenses
  FOR UPDATE TO authenticated
  USING (org_id = public.get_tenant_id()
         AND public.has_bo_permission('manage_expenses'))
  WITH CHECK (org_id = public.get_tenant_id());

DROP POLICY IF EXISTS recurring_expenses_delete ON public.recurring_expenses;
CREATE POLICY recurring_expenses_delete ON public.recurring_expenses
  FOR DELETE TO authenticated
  USING (org_id = public.get_tenant_id()
         AND public.has_bo_permission('manage_expenses'));

DROP POLICY IF EXISTS recurring_expenses_platform_admin_read ON public.recurring_expenses;
CREATE POLICY recurring_expenses_platform_admin_read ON public.recurring_expenses
  FOR SELECT TO authenticated USING (public.is_platform_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.recurring_expenses TO authenticated;

-- ─── EXPENSES (the ledger) ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.expenses (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id      uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  category_id    uuid NOT NULL REFERENCES public.expense_categories(id) ON DELETE RESTRICT,
  reference      text NOT NULL,
  description    text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 300),
  amount         numeric(12,2) NOT NULL CHECK (amount > 0),
  currency       char(3) NOT NULL DEFAULT 'GHS',
  payment_method public.payment_method NOT NULL DEFAULT 'cash',
  vendor_name    text,
  expense_date   date NOT NULL DEFAULT current_date,
  receipt_path   text,
  notes          text,
  status         text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','approved','rejected','cancelled')),
  recurring_expense_id uuid REFERENCES public.recurring_expenses(id) ON DELETE SET NULL,
  created_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at    timestamptz,
  rejection_reason text,
  cancelled_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelled_at   timestamptz,
  cancel_reason  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expenses_reference_unique UNIQUE (org_id, reference)
);

COMMENT ON TABLE public.expenses IS
  'Operating-expense ledger. No DELETE grant — financial records are cancelled, never removed. expense_date is the business day the money was spent (backdatable); created_at is when it was recorded.';
COMMENT ON COLUMN public.expenses.receipt_path IS
  'Path inside the private "receipts" storage bucket (org_id/...); rendered via signed URLs, never public.';

CREATE INDEX IF NOT EXISTS idx_expenses_org_date
  ON public.expenses (org_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_org_branch_date
  ON public.expenses (org_id, branch_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_org_category
  ON public.expenses (org_id, category_id);
CREATE INDEX IF NOT EXISTS idx_expenses_org_pending
  ON public.expenses (org_id, created_at DESC) WHERE status = 'pending';

DROP TRIGGER IF EXISTS set_updated_at ON public.expenses;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS expenses_select ON public.expenses;
CREATE POLICY expenses_select ON public.expenses
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id());

-- INSERT: must be your own record; recording straight to 'approved' requires
-- the approve_expenses permission — a forged direct PostgREST insert with
-- status='approved' fails here, not just in the app layer.
DROP POLICY IF EXISTS expenses_insert ON public.expenses;
CREATE POLICY expenses_insert ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND created_by = auth.uid()
    AND (status = 'pending' OR public.has_bo_permission('approve_expenses'))
  );

-- UPDATE: approvers can touch any row and set any status; everyone else can
-- only touch their own rows and only land on 'pending' (edit / resubmit)
-- or 'cancelled' (withdraw) — never self-approve.
DROP POLICY IF EXISTS expenses_update ON public.expenses;
CREATE POLICY expenses_update ON public.expenses
  FOR UPDATE TO authenticated
  USING (
    org_id = public.get_tenant_id()
    AND (created_by = auth.uid() OR public.has_bo_permission('approve_expenses'))
  )
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND (public.has_bo_permission('approve_expenses') OR status IN ('pending','cancelled'))
  );

DROP POLICY IF EXISTS expenses_platform_admin_read ON public.expenses;
CREATE POLICY expenses_platform_admin_read ON public.expenses
  FOR SELECT TO authenticated USING (public.is_platform_admin());

-- Deliberately NO DELETE grant: cancel/void only.
GRANT SELECT, INSERT, UPDATE ON public.expenses TO authenticated;

-- ─── EXPENSE BUDGETS ────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.expense_budgets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id   uuid REFERENCES public.branches(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.expense_categories(id) ON DELETE CASCADE,
  amount      numeric(12,2) NOT NULL CHECK (amount > 0),
  period_type text NOT NULL CHECK (period_type IN ('monthly','quarterly','yearly')),
  is_active   boolean NOT NULL DEFAULT true,
  created_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.expense_budgets IS
  'Spending limits. branch_id NULL = whole org; category_id NULL = all categories. One budget per (scope, period).';

-- One budget per exact scope+period (NULLs collapsed so "org-wide" is unique).
CREATE UNIQUE INDEX IF NOT EXISTS uq_expense_budgets_scope
  ON public.expense_budgets (
    org_id,
    COALESCE(branch_id,   '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(category_id, '00000000-0000-0000-0000-000000000000'::uuid),
    period_type
  );

CREATE INDEX IF NOT EXISTS idx_expense_budgets_org
  ON public.expense_budgets (org_id, is_active);

DROP TRIGGER IF EXISTS set_updated_at ON public.expense_budgets;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.expense_budgets
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.expense_budgets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS expense_budgets_select ON public.expense_budgets;
CREATE POLICY expense_budgets_select ON public.expense_budgets
  FOR SELECT TO authenticated
  USING (org_id = public.get_tenant_id());

DROP POLICY IF EXISTS expense_budgets_insert ON public.expense_budgets;
CREATE POLICY expense_budgets_insert ON public.expense_budgets
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_tenant_id()
              AND public.has_bo_permission('manage_expense_budgets'));

DROP POLICY IF EXISTS expense_budgets_update ON public.expense_budgets;
CREATE POLICY expense_budgets_update ON public.expense_budgets
  FOR UPDATE TO authenticated
  USING (org_id = public.get_tenant_id()
         AND public.has_bo_permission('manage_expense_budgets'))
  WITH CHECK (org_id = public.get_tenant_id());

DROP POLICY IF EXISTS expense_budgets_delete ON public.expense_budgets;
CREATE POLICY expense_budgets_delete ON public.expense_budgets
  FOR DELETE TO authenticated
  USING (org_id = public.get_tenant_id()
         AND public.has_bo_permission('manage_expense_budgets'));

DROP POLICY IF EXISTS expense_budgets_platform_admin_read ON public.expense_budgets;
CREATE POLICY expense_budgets_platform_admin_read ON public.expense_budgets
  FOR SELECT TO authenticated USING (public.is_platform_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.expense_budgets TO authenticated;

-- ─── AUDIT TRIGGERS ─────────────────────────────────────────────────────────

DROP TRIGGER IF EXISTS audit_log_trigger ON public.expenses;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

DROP TRIGGER IF EXISTS audit_log_trigger ON public.expense_categories;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.expense_categories
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

DROP TRIGGER IF EXISTS audit_log_trigger ON public.recurring_expenses;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.recurring_expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

DROP TRIGGER IF EXISTS audit_log_trigger ON public.expense_budgets;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.expense_budgets
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log();

-- ─── REFERENCE ALLOCATION ───────────────────────────────────────────────────
-- Same shape as next_invoice_number(): FOR UPDATE on the org row so two
-- parallel inserts can't mint the same reference.

CREATE OR REPLACE FUNCTION public.next_expense_reference()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_settings jsonb;
  v_next int;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  IF v_caller_org IS NULL THEN RAISE EXCEPTION 'Caller has no profile'; END IF;

  SELECT settings INTO v_settings
  FROM public.organisations
  WHERE id = v_caller_org
  FOR UPDATE;

  v_next := COALESCE((v_settings->>'expense_next_number')::int, 1);

  UPDATE public.organisations
  SET settings = jsonb_set(
        COALESCE(settings, '{}'::jsonb),
        '{expense_next_number}',
        to_jsonb(v_next + 1),
        true
      )
  WHERE id = v_caller_org;

  RETURN 'EXP-' || lpad(v_next::text, 6, '0');
END;
$$;

GRANT EXECUTE ON FUNCTION public.next_expense_reference() TO authenticated;

-- ─── RECORD A RECURRING EXPENSE ─────────────────────────────────────────────
-- SECURITY INVOKER: the INSERT runs under the caller's RLS, so status is
-- still policed by expenses_insert. Locks the template row so a double-click
-- can't post the same due date twice; advances next_due_date past today in
-- case several periods were skipped, and deactivates past end_date.

CREATE OR REPLACE FUNCTION public.record_recurring_expense(p_recurring_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_tpl    public.recurring_expenses%ROWTYPE;
  v_status text;
  v_ref    text;
  v_expense_id uuid;
  v_due    date;
  v_step   interval;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO v_tpl
  FROM public.recurring_expenses
  WHERE id = p_recurring_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Recurring expense not found'; END IF;
  IF NOT v_tpl.is_active THEN RAISE EXCEPTION 'This recurring expense is no longer active'; END IF;

  v_due := v_tpl.next_due_date;
  v_status := CASE WHEN public.has_bo_permission('approve_expenses')
                   THEN 'approved' ELSE 'pending' END;
  v_ref := public.next_expense_reference();

  INSERT INTO public.expenses (
    org_id, branch_id, category_id, reference, description, amount,
    payment_method, vendor_name, expense_date, notes, status,
    recurring_expense_id, created_by, approved_by, approved_at
  )
  VALUES (
    v_tpl.org_id, v_tpl.branch_id, v_tpl.category_id, v_ref,
    v_tpl.name, v_tpl.amount, v_tpl.payment_method, v_tpl.vendor_name,
    v_due, v_tpl.notes, v_status, v_tpl.id, auth.uid(),
    CASE WHEN v_status = 'approved' THEN auth.uid() END,
    CASE WHEN v_status = 'approved' THEN now() END
  )
  RETURNING id INTO v_expense_id;

  v_step := CASE v_tpl.frequency
    WHEN 'weekly'    THEN interval '7 days'
    WHEN 'monthly'   THEN interval '1 month'
    WHEN 'quarterly' THEN interval '3 months'
    ELSE                  interval '1 year'
  END;

  -- Advance at least one step, and past today if periods were skipped.
  v_due := (v_due + v_step)::date;
  WHILE v_due <= current_date LOOP
    v_due := (v_due + v_step)::date;
  END LOOP;

  UPDATE public.recurring_expenses
  SET next_due_date   = v_due,
      last_recorded_at = now(),
      is_active        = CASE WHEN end_date IS NOT NULL AND v_due > end_date
                              THEN false ELSE is_active END
  WHERE id = p_recurring_id;

  RETURN jsonb_build_object(
    'expense_id', v_expense_id,
    'reference', v_ref,
    'status', v_status,
    'next_due_date', v_due::text
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_recurring_expense(uuid) TO authenticated;

-- ─── REPORT RPCS ────────────────────────────────────────────────────────────
-- 00068 style: SECURITY INVOKER (RLS in force), explicit org filter as an
-- index hint, p_branch_id NULL = All Branches. Dates are INCLUSIVE both ends
-- (expense_date is a date, not a timestamp). Approved rows only; pending is
-- surfaced separately in the summary.

CREATE OR REPLACE FUNCTION public.report_expense_summary(
  p_branch_id uuid,
  p_from date,
  p_to date
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT e.*
    FROM public.expenses e
    WHERE e.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR e.branch_id = p_branch_id)
      AND e.status = 'approved'
      AND e.expense_date >= p_from AND e.expense_date <= p_to
  ),
  prev AS (
    -- Previous period of equal length, ending the day before p_from.
    SELECT COALESCE(sum(e.amount), 0) AS total
    FROM public.expenses e
    WHERE e.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR e.branch_id = p_branch_id)
      AND e.status = 'approved'
      AND e.expense_date >= p_from - ((p_to - p_from) + 1)
      AND e.expense_date <  p_from
  ),
  pending AS (
    SELECT COALESCE(sum(e.amount), 0) AS total, count(*) AS n
    FROM public.expenses e
    WHERE e.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR e.branch_id = p_branch_id)
      AND e.status = 'pending'
  )
  SELECT jsonb_build_object(
    'total',      round(COALESCE((SELECT sum(amount) FROM scoped), 0), 2),
    'count',      COALESCE((SELECT count(*) FROM scoped), 0),
    'avg_daily',  round(COALESCE((SELECT sum(amount) FROM scoped), 0)
                        / GREATEST((p_to - p_from) + 1, 1), 2),
    'prev_total', round((SELECT total FROM prev), 2),
    'largest', (
      SELECT to_jsonb(l) FROM (
        SELECT s.id, s.description, round(s.amount, 2) AS amount,
               s.expense_date::text, c.name AS category_name
        FROM scoped s
        LEFT JOIN public.expense_categories c ON c.id = s.category_id
        ORDER BY s.amount DESC
        LIMIT 1
      ) l
    ),
    'pending_total', round((SELECT total FROM pending), 2),
    'pending_count', (SELECT n FROM pending)
  );
$$;

CREATE OR REPLACE FUNCTION public.report_expense_trend(
  p_branch_id uuid,
  p_from date,
  p_to date,
  p_bucket text DEFAULT 'day'
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.bucket), '[]'::jsonb)
  FROM (
    SELECT date_trunc(
             CASE WHEN p_bucket IN ('day','week','month','quarter','year')
                  THEN p_bucket ELSE 'day' END,
             e.expense_date::timestamp
           )::date::text AS bucket,
           round(sum(e.amount), 2) AS total,
           count(*)                AS count
    FROM public.expenses e
    WHERE e.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR e.branch_id = p_branch_id)
      AND e.status = 'approved'
      AND e.expense_date >= p_from AND e.expense_date <= p_to
    GROUP BY 1
    ORDER BY 1
    LIMIT 400
  ) t;
$$;

-- One breakdown function, dimension-parameterised, instead of five near-
-- identical RPCs. Powers the category chart and the by-branch / by-payment /
-- by-staff / by-vendor report tables.
CREATE OR REPLACE FUNCTION public.report_expense_breakdown(
  p_branch_id uuid,
  p_from date,
  p_to date,
  p_dimension text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.total DESC), '[]'::jsonb)
  FROM (
    SELECT
      CASE p_dimension
        WHEN 'category'       THEN COALESCE(c.id::text, 'none')
        WHEN 'branch'         THEN COALESCE(b.id::text, 'none')
        WHEN 'payment_method' THEN e.payment_method::text
        WHEN 'staff'          THEN COALESCE(e.created_by::text, 'none')
        ELSE COALESCE(NULLIF(trim(e.vendor_name), ''), 'none')
      END AS key_id,
      CASE p_dimension
        WHEN 'category'       THEN COALESCE(c.name, 'Uncategorised')
        WHEN 'branch'         THEN COALESCE(b.name, 'No branch')
        WHEN 'payment_method' THEN e.payment_method::text
        WHEN 'staff'          THEN COALESCE(
          NULLIF(trim(concat(pf.first_name, ' ', pf.last_name)), ''), 'Unknown')
        ELSE COALESCE(NULLIF(trim(e.vendor_name), ''), 'No vendor')
      END AS label,
      round(sum(e.amount), 2) AS total,
      count(*)                AS count
    FROM public.expenses e
    LEFT JOIN public.expense_categories c ON c.id = e.category_id
    LEFT JOIN public.branches b           ON b.id = e.branch_id
    LEFT JOIN public.profiles pf          ON pf.id = e.created_by
    WHERE e.org_id = public.get_tenant_id()
      AND (p_branch_id IS NULL OR e.branch_id = p_branch_id)
      AND e.status = 'approved'
      AND e.expense_date >= p_from AND e.expense_date <= p_to
    GROUP BY 1, 2
    ORDER BY total DESC
    LIMIT 100
  ) t;
$$;

-- Budget utilisation for the period containing p_ref (default today).
-- Org-wide budgets always show; branch budgets show when no branch filter is
-- active or when they match it. spent honours each budget's own scope.
CREATE OR REPLACE FUNCTION public.report_budget_utilization(
  p_branch_id uuid,
  p_ref date DEFAULT current_date
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.pct_used DESC), '[]'::jsonb)
  FROM (
    SELECT
      bud.id,
      bud.branch_id,
      br.name  AS branch_name,
      bud.category_id,
      cat.name AS category_name,
      bud.period_type,
      round(bud.amount, 2) AS amount,
      ps.period_start::text,
      ps.period_end::text,
      round(COALESCE(sp.spent, 0), 2) AS spent,
      CASE WHEN bud.amount > 0
        THEN round(COALESCE(sp.spent, 0) / bud.amount * 100, 1)
        ELSE 0 END AS pct_used
    FROM public.expense_budgets bud
    LEFT JOIN public.branches br           ON br.id = bud.branch_id
    LEFT JOIN public.expense_categories cat ON cat.id = bud.category_id
    CROSS JOIN LATERAL (
      SELECT
        date_trunc(CASE bud.period_type WHEN 'monthly' THEN 'month'
                                        WHEN 'quarterly' THEN 'quarter'
                                        ELSE 'year' END,
                   p_ref::timestamp)::date AS period_start,
        (date_trunc(CASE bud.period_type WHEN 'monthly' THEN 'month'
                                         WHEN 'quarterly' THEN 'quarter'
                                         ELSE 'year' END,
                    p_ref::timestamp)
         + CASE bud.period_type WHEN 'monthly' THEN interval '1 month'
                                WHEN 'quarterly' THEN interval '3 months'
                                ELSE interval '1 year' END
         - interval '1 day')::date AS period_end
    ) ps
    LEFT JOIN LATERAL (
      SELECT sum(e.amount) AS spent
      FROM public.expenses e
      WHERE e.org_id = bud.org_id
        AND e.status = 'approved'
        AND e.expense_date >= ps.period_start
        AND e.expense_date <= ps.period_end
        AND (bud.branch_id   IS NULL OR e.branch_id   = bud.branch_id)
        AND (bud.category_id IS NULL OR e.category_id = bud.category_id)
    ) sp ON true
    WHERE bud.org_id = public.get_tenant_id()
      AND bud.is_active
      AND (p_branch_id IS NULL OR bud.branch_id IS NULL OR bud.branch_id = p_branch_id)
    LIMIT 100
  ) t;
$$;

GRANT EXECUTE ON FUNCTION public.report_expense_summary(uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_expense_trend(uuid, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_expense_breakdown(uuid, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_budget_utilization(uuid, date) TO authenticated;

-- ─── RECEIPTS STORAGE (private) ─────────────────────────────────────────────
-- Unlike avatars/products/org-assets this bucket is PRIVATE: receipts are
-- financial documents. Reads and writes are both gated to the tenant folder;
-- the app uses signed URLs for display.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'receipts',
  'receipts',
  false,
  10485760, -- 10 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

DROP POLICY IF EXISTS "receipts_org_read" ON storage.objects;
CREATE POLICY "receipts_org_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "receipts_org_insert" ON storage.objects;
CREATE POLICY "receipts_org_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "receipts_org_delete" ON storage.objects;
CREATE POLICY "receipts_org_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

-- ─── DEFAULT CATEGORY SEEDING ───────────────────────────────────────────────
-- Seeded via an AFTER INSERT trigger on organisations (covers signup AND any
-- other org-creation path), plus a one-off backfill for existing orgs.
-- Idempotent through the (org_id, lower(name)) unique index.

CREATE OR REPLACE FUNCTION public.seed_default_expense_categories(p_org_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.expense_categories (org_id, name, is_system, sort_order)
  SELECT p_org_id, c.name, true, c.ord
  FROM (VALUES
    ('Rent', 1), ('Electricity', 2), ('Water', 3),
    ('Internet & Communication', 4), ('Transportation', 5), ('Fuel', 6),
    ('Salaries & Wages', 7), ('Repairs & Maintenance', 8),
    ('Office Supplies', 9), ('Marketing & Advertising', 10),
    ('Security', 11), ('Cleaning', 12), ('Delivery', 13),
    ('Professional Services', 14), ('Software & Subscriptions', 15),
    ('Bank Charges', 16), ('Taxes & Levies', 17), ('Insurance', 18),
    ('Miscellaneous', 19)
  ) AS c(name, ord)
  ON CONFLICT (org_id, lower(name)) DO NOTHING;
$$;

REVOKE ALL ON FUNCTION public.seed_default_expense_categories(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.tg_seed_expense_categories()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.seed_default_expense_categories(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_seed_expense_categories ON public.organisations;
CREATE TRIGGER trg_seed_expense_categories
  AFTER INSERT ON public.organisations
  FOR EACH ROW EXECUTE FUNCTION public.tg_seed_expense_categories();

-- Backfill every existing org.
DO $$
DECLARE v_org uuid;
BEGIN
  FOR v_org IN SELECT id FROM public.organisations LOOP
    PERFORM public.seed_default_expense_categories(v_org);
  END LOOP;
END $$;

-- ─── PERMISSION BACKFILL (existing orgs) ────────────────────────────────────
-- Same shape as 00067: append each key where missing, correct role-name list
-- (the seeded admin role is named 'Administrator').

UPDATE public.custom_roles
SET permissions = jsonb_set(
  permissions, '{back_office}',
  (permissions->'back_office') || '["view_expenses"]'::jsonb)
WHERE lower(name) IN ('owner','admin','administrator','manager','super_admin','accountant')
  AND NOT (permissions->'back_office' ? 'view_expenses');

UPDATE public.custom_roles
SET permissions = jsonb_set(
  permissions, '{back_office}',
  (permissions->'back_office') || '["manage_expenses"]'::jsonb)
WHERE lower(name) IN ('owner','admin','administrator','manager','super_admin','accountant')
  AND NOT (permissions->'back_office' ? 'manage_expenses');

UPDATE public.custom_roles
SET permissions = jsonb_set(
  permissions, '{back_office}',
  (permissions->'back_office') || '["approve_expenses"]'::jsonb)
WHERE lower(name) IN ('owner','admin','administrator','manager','super_admin','accountant')
  AND NOT (permissions->'back_office' ? 'approve_expenses');

UPDATE public.custom_roles
SET permissions = jsonb_set(
  permissions, '{back_office}',
  (permissions->'back_office') || '["manage_expense_budgets"]'::jsonb)
WHERE lower(name) IN ('owner','admin','administrator','super_admin','accountant')
  AND NOT (permissions->'back_office' ? 'manage_expense_budgets');

-- ─── FIX THE SIGNUP SEED ────────────────────────────────────────────────────
-- Recreated from the LIVE deployed definition (verified via
-- pg_get_functiondef on 2026-08-03), which post-dates 00067: migrations
-- 00069/00071-72 changed the seed to default payment methods
-- ['cash','mobile_money'] and REMOVED the auto-trial subscription
-- (pay-to-activate model). Do NOT copy 00067's body here — that would
-- regress both. The only change in this version: the Owner / Administrator /
-- Manager back_office arrays gain the expense permissions (Owner and
-- Administrator additionally get manage_expense_budgets). Expense-category
-- seeding needs no change here — the organisations INSERT fires
-- trg_seed_expense_categories.

CREATE OR REPLACE FUNCTION public.complete_signup(
  p_business_name text,
  p_industry public.industry_type,
  p_first_name text,
  p_last_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_user_email text;
  v_org_id uuid;
  v_branch_id uuid;
  v_slug text;
  v_slug_suffix integer := 0;
  v_final_slug text;
  v_categories text[];
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT email INTO v_user_email FROM auth.users WHERE id = v_user_id;
  IF v_user_email IS NULL THEN RAISE EXCEPTION 'User email not found'; END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user_id) THEN
    RAISE EXCEPTION 'Signup already completed for this user';
  END IF;

  v_slug := lower(regexp_replace(p_business_name, '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  IF length(v_slug) = 0 THEN v_slug := 'business'; END IF;

  v_final_slug := v_slug;
  WHILE EXISTS (SELECT 1 FROM public.organisations WHERE slug = v_final_slug) LOOP
    v_slug_suffix := v_slug_suffix + 1;
    v_final_slug := v_slug || '-' || v_slug_suffix::text;
  END LOOP;

  INSERT INTO public.organisations (name, slug, plan, industry, settings, features)
  VALUES (
    p_business_name,
    v_final_slug,
    'starter',
    p_industry,
    jsonb_build_object(
      'currency', 'GHS',
      'locale', 'en-GH',
      'timezone', 'Africa/Accra',
      'tax_label', 'VAT',
      'default_tax_rate', 0.15,
      'tax_inclusive_pricing', false,
      'receipt_header', '',
      'receipt_footer', 'Thank you for your purchase!',
      'invoice_prefix', 'INV',
      'invoice_next_number', 1,
      'low_stock_threshold', 10,
      'allow_negative_stock', false,
      'require_customer_for_credit', true,
      'cashier_max_discount_percent', 5,
      'refund_requires_manager_pin', true,
      'auto_print_receipt', true,
      'theme', jsonb_build_object(
        'primary_color', '#96ca2d',
        'accent_color', '#bdf271',
        'business_name_display', p_business_name
      ),
      'payment_methods_enabled', jsonb_build_array('cash', 'mobile_money')
    ),
    jsonb_build_object(
      'max_branches', 10,
      'max_users', 5,
      'max_products', 500
    )
  )
  RETURNING id INTO v_org_id;

  INSERT INTO public.custom_roles (org_id, name, color, is_built_in, sort_order, permissions)
  VALUES
    (v_org_id, 'Owner', 'bg-orange-500', true, 1,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_billing","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices","manage_invoices","view_expenses","manage_expenses","approve_expenses","manage_expense_budgets"]}'::jsonb),
    (v_org_id, 'Administrator', 'bg-purple-500', true, 2,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices","manage_invoices","view_expenses","manage_expenses","approve_expenses","manage_expense_budgets"]}'::jsonb),
    (v_org_id, 'Manager', 'bg-blue-500', true, 3,
      '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_invoices","view_expenses","manage_expenses","approve_expenses"]}'::jsonb),
    (v_org_id, 'Cashier', 'bg-green-500', true, 4,
      '{"pos_enabled":true,"back_office_enabled":false,"pos":["accept_payments"],"back_office":[]}'::jsonb)
  ON CONFLICT (org_id, name) DO NOTHING;

  INSERT INTO public.branches (org_id, name, is_active)
  VALUES (v_org_id, 'Main Branch', true)
  RETURNING id INTO v_branch_id;

  INSERT INTO public.profiles (
    id, org_id, branch_id, first_name, last_name, email, role, is_active
  )
  VALUES (
    v_user_id, v_org_id, v_branch_id, p_first_name, p_last_name,
    v_user_email, 'Owner', true
  );

  CASE p_industry
    WHEN 'retail' THEN
      v_categories := ARRAY['Electronics', 'Clothing', 'Accessories', 'Home & Living', 'Health & Beauty', 'Stationery', 'Toys & Games', 'Other'];
    WHEN 'supermarket' THEN
      v_categories := ARRAY['Beverages', 'Snacks & Confectionery', 'Dairy & Eggs', 'Bakery', 'Canned Goods', 'Cereals & Grains', 'Fruits & Vegetables', 'Meat & Poultry', 'Seafood', 'Frozen Foods', 'Household', 'Personal Care', 'Baby Products', 'Other'];
    WHEN 'pharmacy' THEN
      v_categories := ARRAY['Prescription Drugs', 'Over-the-Counter', 'Vitamins & Supplements', 'First Aid', 'Personal Care', 'Baby Care', 'Medical Devices', 'Skin Care', 'Eye Care', 'Other'];
    WHEN 'restaurant' THEN
      v_categories := ARRAY['Starters', 'Main Course', 'Sides', 'Desserts', 'Beverages', 'Alcoholic Drinks', 'Specials', 'Other'];
    WHEN 'wholesale' THEN
      v_categories := ARRAY['Fast Moving Goods', 'Bulk Items', 'Beverages', 'Household', 'Electronics', 'Stationery', 'Other'];
    ELSE
      v_categories := ARRAY['General', 'Products', 'Services', 'Other'];
  END CASE;

  FOR i IN 1..array_length(v_categories, 1) LOOP
    INSERT INTO public.categories (org_id, branch_id, name, sort_order)
    VALUES (v_org_id, v_branch_id, v_categories[i], i);
  END LOOP;

  -- NOTE: No subscription is created here. StorePilot is pay-to-activate —
  -- the org stays locked (Subscription Required) until a verified HarpoonSMS
  -- payment provisions an active subscription via apply_paid_subscription().

  RETURN jsonb_build_object(
    'org_id', v_org_id,
    'branch_id', v_branch_id,
    'profile_id', v_user_id
  );
END;
$$;
