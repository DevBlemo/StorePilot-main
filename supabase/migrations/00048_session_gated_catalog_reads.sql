-- ============================================================================
-- STOREPILOT — Session-gated admin reads on products + categories
-- ─────────────────────────────────────────────────────────────────────────────
-- Step 8 follow-up to step 5 (00046). The original support-sessions
-- migration gated reads on the most-sensitive tenant tables (profiles,
-- customers, orders, invoices, payments, audit_logs) but left products
-- and categories alone. Their RLS is still tenant-only — meaning a
-- platform admin can't see them AT ALL without going through a
-- SECURITY DEFINER function.
--
-- Now that the admin UI has org-data viewers for orders / products /
-- customers (the new pages under /admin/subscriptions/[id]/...), the
-- products + categories tables need the same session-gated admin
-- read pattern.
--
-- Pattern matches 00046 exactly: tenant policy untouched, new admin
-- policy requires an active support session for the org.
-- ============================================================================

DROP POLICY IF EXISTS products_admin_session_read ON public.products;
CREATE POLICY products_admin_session_read ON public.products
  FOR SELECT TO authenticated
  USING (public.has_active_support_session(org_id));

DROP POLICY IF EXISTS categories_admin_session_read ON public.categories;
CREATE POLICY categories_admin_session_read ON public.categories
  FOR SELECT TO authenticated
  USING (public.has_active_support_session(org_id));
