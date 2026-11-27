-- ============================================================================
-- STOREPILOT — Grant `manage_invoices` to existing seeded roles
-- ─────────────────────────────────────────────────────────────────────────────
-- The Invoice Management module (00029) introduced a `manage_invoices`
-- back-office permission that gates the sidebar entry, the /invoices routes,
-- and the settings/invoice-template page. The TypeScript defaults in
-- src/lib/auth/permissions.ts already include it for owner/admin/manager,
-- but `resolvePermissions` reads from `custom_roles` first when a row
-- exists — and migration 00012 seeded those rows *before* the key existed.
--
-- Net effect: existing orgs see no Invoices link in their sidebar even
-- though the code is deployed. This migration patches the seeded JSON in
-- place so the new key shows up without forcing every admin to open the
-- access-rights screen and tick a checkbox.
--
-- Idempotent — uses jsonb operators that no-op if the value already exists.
-- ============================================================================

-- Helper: append a permission key to back_office array if not already there.
-- Inlined as a CTE per role so the query stays readable and re-runnable.

UPDATE public.custom_roles
SET permissions = jsonb_set(
  permissions,
  '{back_office}',
  CASE
    WHEN permissions->'back_office' ? 'manage_invoices'
      THEN permissions->'back_office'
    ELSE (permissions->'back_office') || '["manage_invoices"]'::jsonb
  END
)
WHERE lower(name) IN ('owner', 'admin', 'manager', 'super_admin', 'accountant')
  AND NOT (permissions->'back_office' ? 'manage_invoices');
