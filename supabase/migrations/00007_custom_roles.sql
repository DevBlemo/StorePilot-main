-- ============================================================================
-- STOREPILOT — Custom Roles & Permissions Table (Phase 1)
-- ─────────────────────────────────────────────────────────────────────────────
-- Stores custom role definitions with granular POS and Back Office permissions.
--
-- Built-in roles (owner, admin, manager, cashier) are seeded as rows so
-- their permissions can be customized per organisation. Custom roles
-- (e.g. Supervisor, Stock Keeper) can be created by admins.
--
-- The `permissions` JSONB column stores:
-- {
--   "pos_enabled": true,
--   "back_office_enabled": true,
--   "pos": ["accept_payments", "apply_discounts", ...],
--   "back_office": ["view_sales_reports", "manage_items", ...]
-- }
-- ============================================================================

CREATE TABLE public.custom_roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name        text NOT NULL,
  color       text NOT NULL DEFAULT 'bg-gray-500',
  is_built_in boolean NOT NULL DEFAULT false,
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  employee_count integer NOT NULL DEFAULT 0,
  sort_order  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT custom_roles_unique_name UNIQUE (org_id, name)
);

COMMENT ON TABLE public.custom_roles IS 'Custom role definitions with granular POS and Back Office permissions per organisation';

-- Index
CREATE INDEX idx_custom_roles_org ON public.custom_roles(org_id);

-- RLS
ALTER TABLE public.custom_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY role_tenant ON public.custom_roles
  FOR ALL
  USING (org_id = public.get_tenant_id())
  WITH CHECK (org_id = public.get_tenant_id());

-- Updated_at trigger
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.custom_roles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- Seed built-in roles for existing organisations
-- (New orgs will get these via updated complete_signup)
-- ============================================================================

-- Seed for all existing orgs
INSERT INTO public.custom_roles (org_id, name, color, is_built_in, sort_order, permissions)
SELECT
  o.id,
  role_data.name,
  role_data.color,
  true,
  role_data.sort_order,
  role_data.permissions::jsonb
FROM public.organisations o
CROSS JOIN (VALUES
  (
    'Owner',
    'bg-orange-500',
    1,
    '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_billing","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices"]}'
  ),
  (
    'Administrator',
    'bg-purple-500',
    2,
    '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees","manage_customers","manage_features","manage_payment_types","manage_loyalty","manage_taxes","manage_pos_devices"]}'
  ),
  (
    'Manager',
    'bg-blue-500',
    3,
    '{"pos_enabled":true,"back_office_enabled":true,"pos":["accept_payments","apply_discounts","change_taxes","open_cash_drawer","view_receipts","perform_refunds","reprint_receipts","manage_items","view_cost","change_settings"],"back_office":["view_sales_reports","cancel_receipts","bo_manage_items","bo_view_cost","manage_employees"]}'
  ),
  (
    'Cashier',
    'bg-green-500',
    4,
    '{"pos_enabled":true,"back_office_enabled":false,"pos":["accept_payments"],"back_office":[]}'
  )
) AS role_data(name, color, sort_order, permissions)
ON CONFLICT (org_id, name) DO NOTHING;
