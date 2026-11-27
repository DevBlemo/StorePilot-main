-- ============================================================================
-- STOREPILOT — Platform-admin visibility into tenant expenses
-- ─────────────────────────────────────────────────────────────────────────────
-- Two gaps left by 00078, both of which make the admin tenant viewer unable to
-- show a tenant's expense module:
--
-- 1. RECEIPTS. The private "receipts" bucket gates every operation on
--      (storage.foldername(name))[1] = public.get_tenant_id()::text
--    A platform admin has no tenant_id matching a customer's folder, so support
--    staff reviewing an expense could see the row but never open its receipt.
--    Receipts are often the only evidence behind a disputed expense.
--
-- 2. AGGREGATES. report_expense_summary / _trend / _breakdown (00078) are
--    SECURITY INVOKER and filter on org_id = get_tenant_id(). For a platform
--    admin that predicate is never true, so they return zeros rather than an
--    error — the worst failure mode, because the page looks like it worked.
--    admin_expense_metrics() is the admin-side counterpart, taking the org
--    explicitly the way admin_org_metrics (00074) does.
--
-- Session gating: 00078 followed the 00073 convention (is_platform_admin())
-- for the expense TABLES. Both objects added here go further and require an
-- active support session, matching how the other FINANCIAL tables are treated
-- (orders / payments / invoices / customers are all has_active_support_session
-- under 00046). Rationale differs slightly per object:
--   - a receipt is a file: once a signed URL is minted it leaves the app and
--     no page guard can gate it;
--   - the metrics RPC returns whole-org money totals in one call.
-- Every tenant-viewer page already refuses to render without a session, so
-- neither change alters an admin workflow — it closes the gap between what
-- the UI enforces and what the database enforces.
--
-- Read-only throughout: no admin INSERT/UPDATE/DELETE is granted on receipts
-- or expenses. Support staff may inspect a tenant's financial evidence,
-- never alter it.
-- ============================================================================

-- ─── SAFE PATH → ORG ID ─────────────────────────────────────────────────────
-- Receipt paths are "<org_id>/expenses/<file>" (uploadReceipt in
-- src/lib/expenses/receipts.ts). A direct ::uuid cast inside a policy would
-- raise on any object whose first segment isn't a UUID, surfacing as a hard
-- error on an unrelated listing rather than a filtered-out row. Returning
-- NULL instead makes the policy simply not match.

CREATE OR REPLACE FUNCTION public.storage_path_org_id(p_name text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN (storage.foldername(p_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN ((storage.foldername(p_name))[1])::uuid
    ELSE NULL
  END;
$$;

COMMENT ON FUNCTION public.storage_path_org_id(text) IS
  'First path segment of a storage object name as a uuid, or NULL when it is not a uuid. Used by tenant-scoped storage policies.';

REVOKE ALL ON FUNCTION public.storage_path_org_id(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_path_org_id(text) TO authenticated;

-- ─── ADMIN RECEIPT READ ─────────────────────────────────────────────────────
-- Additive: receipts_org_read is untouched, so tenant access is unchanged.
-- Postgres ORs permissive policies together.

DROP POLICY IF EXISTS "receipts_admin_session_read" ON storage.objects;
CREATE POLICY "receipts_admin_session_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND public.is_platform_admin()
    AND public.has_active_support_session(public.storage_path_org_id(name))
  );

-- ─── ADMIN EXPENSE METRICS ──────────────────────────────────────────────────
-- Admin-side counterpart to the 00078 tenant report RPCs. Takes p_org_id
-- explicitly (the caller is not a member of the tenant) and re-verifies
-- authority itself rather than trusting the page that called it.
--
-- Date range is optional: NULL/NULL means all time, so the viewer can open on
-- a complete picture without inventing a default window. Ranges are inclusive
-- on both ends, matching 00078 (expense_date is a date, not a timestamp).
--
-- Status handling mirrors the tenant reports: money totals count APPROVED
-- rows only, with pending surfaced separately so support can see a backlog.
-- Rejected and cancelled are counted but never summed into spending.

CREATE OR REPLACE FUNCTION public.admin_expense_metrics(
  p_org_id uuid,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_active_support_session(p_org_id) THEN
    RAISE EXCEPTION 'An active support session is required to read expense figures'
      USING ERRCODE = '42501';
  END IF;

  WITH scoped AS (
    SELECT e.*
    FROM public.expenses e
    WHERE e.org_id = p_org_id
      AND (p_from IS NULL OR e.expense_date >= p_from)
      AND (p_to   IS NULL OR e.expense_date <= p_to)
  ),
  approved AS (SELECT * FROM scoped WHERE status = 'approved')
  SELECT jsonb_build_object(
    'total_spent',     round(COALESCE((SELECT sum(amount) FROM approved), 0), 2),
    'approved_count',  (SELECT count(*) FROM approved),
    'pending_total',   round(COALESCE((SELECT sum(amount) FROM scoped WHERE status = 'pending'), 0), 2),
    'pending_count',   (SELECT count(*) FROM scoped WHERE status = 'pending'),
    'rejected_count',  (SELECT count(*) FROM scoped WHERE status = 'rejected'),
    'cancelled_count', (SELECT count(*) FROM scoped WHERE status = 'cancelled'),
    'total_count',     (SELECT count(*) FROM scoped),
    'with_receipt',    (SELECT count(*) FROM scoped WHERE receipt_path IS NOT NULL),
    'first_expense_date', (SELECT min(expense_date)::text FROM scoped),
    'last_expense_date',  (SELECT max(expense_date)::text FROM scoped),
    'largest', (
      SELECT to_jsonb(l) FROM (
        SELECT a.id, a.reference, a.description, round(a.amount, 2) AS amount,
               a.expense_date::text, c.name AS category_name
        FROM approved a
        LEFT JOIN public.expense_categories c ON c.id = a.category_id
        ORDER BY a.amount DESC
        LIMIT 1
      ) l
    ),
    'by_category', COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.total DESC)
      FROM (
        SELECT COALESCE(c.name, 'Uncategorised') AS label,
               round(sum(a.amount), 2) AS total,
               count(*) AS count
        FROM approved a
        LEFT JOIN public.expense_categories c ON c.id = a.category_id
        GROUP BY c.name
        ORDER BY sum(a.amount) DESC
        LIMIT 50
      ) t
    ), '[]'::jsonb),
    'by_branch', COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.total DESC)
      FROM (
        SELECT COALESCE(b.name, 'No branch') AS label,
               round(sum(a.amount), 2) AS total,
               count(*) AS count
        FROM approved a
        LEFT JOIN public.branches b ON b.id = a.branch_id
        GROUP BY b.name
        ORDER BY sum(a.amount) DESC
        LIMIT 50
      ) t
    ), '[]'::jsonb),
    'by_payment_method', COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.total DESC)
      FROM (
        SELECT a.payment_method::text AS label,
               round(sum(a.amount), 2) AS total,
               count(*) AS count
        FROM approved a
        GROUP BY a.payment_method
        ORDER BY sum(a.amount) DESC
      ) t
    ), '[]'::jsonb),
    'by_staff', COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.total DESC)
      FROM (
        SELECT COALESCE(NULLIF(trim(concat(pf.first_name, ' ', pf.last_name)), ''), 'Unknown') AS label,
               round(sum(a.amount), 2) AS total,
               count(*) AS count
        FROM approved a
        LEFT JOIN public.profiles pf ON pf.id = a.created_by
        GROUP BY pf.first_name, pf.last_name
        ORDER BY sum(a.amount) DESC
        LIMIT 50
      ) t
    ), '[]'::jsonb),
    'categories', jsonb_build_object(
      'total',    (SELECT count(*) FROM public.expense_categories WHERE org_id = p_org_id),
      'active',   (SELECT count(*) FROM public.expense_categories WHERE org_id = p_org_id AND is_active),
      'custom',   (SELECT count(*) FROM public.expense_categories WHERE org_id = p_org_id AND NOT is_system)
    ),
    'budgets',   (SELECT count(*) FROM public.expense_budgets   WHERE org_id = p_org_id AND is_active),
    'recurring', jsonb_build_object(
      'total',   (SELECT count(*) FROM public.recurring_expenses WHERE org_id = p_org_id),
      'active',  (SELECT count(*) FROM public.recurring_expenses WHERE org_id = p_org_id AND is_active),
      'overdue', (SELECT count(*) FROM public.recurring_expenses
                   WHERE org_id = p_org_id AND is_active AND next_due_date < current_date)
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION public.admin_expense_metrics(uuid, date, date) IS
  'Whole-org expense aggregates for the platform-admin tenant viewer. Requires platform admin AND an active support session for p_org_id. Money totals count approved rows only.';

REVOKE ALL ON FUNCTION public.admin_expense_metrics(uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_expense_metrics(uuid, date, date) TO authenticated;

-- ─── BUDGET UTILISATION FOR THE ADMIN VIEWER ────────────────────────────────
-- report_budget_utilization (00078) is likewise SECURITY INVOKER + tenant
-- scoped. Same shape, explicit org, same authority checks.

CREATE OR REPLACE FUNCTION public.admin_budget_utilization(
  p_org_id uuid,
  p_ref date DEFAULT current_date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_active_support_session(p_org_id) THEN
    RAISE EXCEPTION 'An active support session is required to read budget figures'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.pct_used DESC), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT
      bud.id,
      br.name  AS branch_name,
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
    LEFT JOIN public.branches br            ON br.id  = bud.branch_id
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
    WHERE bud.org_id = p_org_id
      AND bud.is_active
    LIMIT 100
  ) t;

  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION public.admin_budget_utilization(uuid, date) IS
  'Budget usage for the platform-admin tenant viewer. Requires platform admin AND an active support session for p_org_id.';

REVOKE ALL ON FUNCTION public.admin_budget_utilization(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_budget_utilization(uuid, date) TO authenticated;
