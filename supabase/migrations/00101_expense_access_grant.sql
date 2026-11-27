-- ─────────────────────────────────────────────────────────────────────────────
-- 00101 — Owner-granted Expenses access for individual employees
--
-- The same pattern as 00088 (can_apply_discounts): a role-wide grant would
-- open Expenses to every cashier at once, so the owner can switch it on for
-- one person instead (profiles.can_manage_expenses).
--
-- WHAT IT GIVES   view_expenses, manage_expenses and manage_expense_budgets:
--                 record, edit, cancel and view expenses, their history,
--                 categories, budgets and recurring expenses.
-- WHAT IT DOESN'T approve_expenses. Expenses recorded by someone holding only
--                 this grant are saved as Pending and count in reports once
--                 an owner or manager approves them (RLS below and 00078).
--
-- ENFORCED IN     has_bo_permission(), which every expense RLS policy calls,
--                 so revoking the grant stops the very next request. The app
--                 checks the same thing (lib/auth/permissions.ts
--                 applyIndividualGrants) to show and hide the module.
--
-- WHO CAN GRANT   Owners and admins only, judged on the EFFECTIVE user (the
--                 PIN cashier punched in on a shared till, if there is one).
--                 profiles is updatable by any member of the org, so without
--                 the trigger a cashier could switch it on for themselves.
--
-- ATTRIBUTION     On a shared till the session belongs to the manager who
--                 unlocked it, while the person at the keyboard is the
--                 cashier who punched in with their PIN. effective_user_id()
--                 is that person, and expense records and their activity
--                 trail are attributed to them, not to the device's owner.
--                 A cashier's own login always acts as themselves: naming
--                 someone else as the "active cashier" can't move their
--                 actions onto another person's name.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- ─── The grant ──────────────────────────────────────────────────────────────

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS can_manage_expenses boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.can_manage_expenses IS
  'Owner/admin grant opening the Expenses module (record, edit, view, categories, budgets, recurring; not approval) to this employee, regardless of role.';

CREATE OR REPLACE FUNCTION public.tg_guard_expense_permission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_actor uuid;
  v_actor_role text;
  v_actor_org uuid;
BEGIN
  -- Service-role and SQL-editor writes are trusted.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT coalesce(NEW.can_manage_expenses, false) THEN
      RETURN NEW;
    END IF;
  ELSIF NEW.can_manage_expenses IS NOT DISTINCT FROM OLD.can_manage_expenses THEN
    RETURN NEW;
  END IF;

  v_actor := coalesce(
    (SELECT s.active_cashier_id FROM public.pos_device_sessions s WHERE s.user_id = auth.uid()),
    auth.uid()
  );

  SELECT lower(p.role), p.org_id INTO v_actor_role, v_actor_org
  FROM public.profiles p
  WHERE p.id = v_actor;

  IF v_actor_role IS NULL
     OR v_actor_role NOT IN ('owner', 'admin', 'administrator', 'super_admin')
     OR v_actor_org IS DISTINCT FROM NEW.org_id THEN
    RAISE EXCEPTION USING
      errcode = '42501',
      message = 'Only an owner or admin can change who may use Expenses.';
  END IF;

  RETURN NEW;
END;
$$;

-- SECURITY INVOKER on purpose. Inside a SECURITY DEFINER function
-- current_user is the function's owner, so the "trusted writer" check
-- above would pass for everyone and the guard would never refuse anyone.
-- As invoker it sees the caller's role ('authenticated' from the app and
-- the API), and it only reads rows the caller can already read.

-- The same mistake made 00088's price-permission guard a no-op: a cashier
-- could switch "Can adjust prices" on for themselves through the API.
ALTER FUNCTION public.tg_guard_price_permission() SECURITY INVOKER;

DROP TRIGGER IF EXISTS guard_expense_permission ON public.profiles;
CREATE TRIGGER guard_expense_permission
  BEFORE INSERT OR UPDATE OF can_manage_expenses ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_expense_permission();

-- ─── Who is really acting ───────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.effective_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT s.active_cashier_id
       FROM public.pos_device_sessions s
       JOIN public.profiles me ON me.id = s.user_id
       JOIN public.profiles c  ON c.id = s.active_cashier_id
      WHERE s.user_id = auth.uid()
        AND c.org_id = me.org_id
        AND lower(coalesce(me.role, '')) <> 'cashier'),
    auth.uid()
  )
$$;

COMMENT ON FUNCTION public.effective_user_id() IS
  'The person at the keyboard: the PIN cashier punched in on a shared till, else the signed-in user. A cashier''s own login is always themselves.';

REVOKE ALL ON FUNCTION public.effective_user_id() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.effective_user_id() TO authenticated;

-- ─── Permission check honours the grant ─────────────────────────────────────
-- Unchanged from before except the first block.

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
  -- An owner's individual Expenses grant (00101). Read fresh on every
  -- call, so revoking it takes effect on the next request.
  IF p_perm IN ('view_expenses', 'manage_expenses', 'manage_expense_budgets')
     AND EXISTS (
       SELECT 1 FROM public.profiles
       WHERE id = auth.uid()
         AND org_id = public.get_tenant_id()
         AND can_manage_expenses
     ) THEN
    RETURN true;
  END IF;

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

-- ─── Expenses are recorded under the person who entered them ────────────────

DROP POLICY IF EXISTS expenses_insert ON public.expenses;
-- Saving and editing now also need Expenses permission. Before this, the
-- policies only checked the business and the author, so anyone signed in
-- (a cashier with no access at all, or one whose access was just revoked)
-- could save a pending expense straight through the API.
CREATE POLICY expenses_insert ON public.expenses
  FOR INSERT
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND created_by IN (auth.uid(), public.effective_user_id())
    AND (
      public.has_bo_permission('approve_expenses')
      OR (status = 'pending' AND public.has_bo_permission('manage_expenses'))
    )
  );

DROP POLICY IF EXISTS expenses_update ON public.expenses;
CREATE POLICY expenses_update ON public.expenses
  FOR UPDATE
  USING (
    org_id = public.get_tenant_id()
    AND ((created_by IN (auth.uid(), public.effective_user_id())
          AND public.has_bo_permission('manage_expenses'))
         OR public.has_bo_permission('approve_expenses'))
  )
  WITH CHECK (
    org_id = public.get_tenant_id()
    AND (public.has_bo_permission('approve_expenses')
         OR status = ANY (ARRAY['pending', 'cancelled']))
  );

-- ─── Activity trail names the person at the keyboard ────────────────────────
-- tg_audit_log is unchanged except that a trigger created with the argument
-- 'effective' records effective_user_id() instead of auth.uid(). Only the
-- expense tables use it; every other table logs exactly as before.

CREATE OR REPLACE FUNCTION public.tg_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_user_id   uuid;
  v_org_id    uuid;
  v_entity_id uuid;
  v_action    text;
  v_old       jsonb;
  v_new       jsonb;
  v_row       jsonb;
BEGIN
  -- Belt: skip the audit on direct DELETE of organisations. (Trigger
  -- doesn't fire here after step 1 below, but the check stays for
  -- defence in depth if the trigger is ever re-attached.)
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'organisations' THEN
    RETURN OLD;
  END IF;

  IF TG_NARGS > 0 AND TG_ARGV[0] = 'effective' THEN
    v_user_id := public.effective_user_id();
  ELSE
    v_user_id := auth.uid();
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
    v_old := v_row;
    v_action := 'delete';
  ELSIF TG_OP = 'INSERT' THEN
    v_row := to_jsonb(NEW);
    v_new := v_row;
    v_action := 'create';
  ELSE  -- UPDATE
    v_row := to_jsonb(NEW);
    v_old := to_jsonb(OLD);
    v_new := v_row;
    v_action := 'update';
  END IF;

  v_entity_id := nullif(v_row->>'id', '')::uuid;

  IF TG_TABLE_NAME = 'organisations' THEN
    v_org_id := v_entity_id;
  ELSIF TG_TABLE_NAME = 'purchase_order_items' THEN
    SELECT po.org_id INTO v_org_id
    FROM public.purchase_orders po
    WHERE po.id = nullif(v_row->>'po_id', '')::uuid;
  ELSE
    v_org_id := nullif(v_row->>'org_id', '')::uuid;
  END IF;

  IF v_org_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Braces: during a cascade DELETE on an org, dependent rows fire
  -- their AFTER triggers. PostgreSQL's exact ordering of the parent's
  -- physical deletion vs each cascaded child's trigger is not something
  -- we want to depend on — so verify the org actually still exists
  -- before inserting an audit row that references it. If it's gone,
  -- skip silently (the audit row would just cascade-delete anyway).
  IF NOT EXISTS (SELECT 1 FROM public.organisations WHERE id = v_org_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  INSERT INTO public.audit_logs (
    org_id, user_id, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    v_org_id,
    v_user_id,
    v_action,
    TG_TABLE_NAME,
    v_entity_id,
    v_old,
    v_new
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS audit_log_trigger ON public.expenses;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR DELETE OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log('effective');

DROP TRIGGER IF EXISTS audit_log_trigger ON public.expense_categories;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR DELETE OR UPDATE ON public.expense_categories
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log('effective');

DROP TRIGGER IF EXISTS audit_log_trigger ON public.expense_budgets;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR DELETE OR UPDATE ON public.expense_budgets
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log('effective');

DROP TRIGGER IF EXISTS audit_log_trigger ON public.recurring_expenses;
CREATE TRIGGER audit_log_trigger
  AFTER INSERT OR DELETE OR UPDATE ON public.recurring_expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_log('effective');

COMMIT;
