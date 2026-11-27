-- ============================================================================
-- STOREPILOT — Foundation Migration (Phase 1)
-- Creates all core tables, enums, RLS policies, indexes, and functions
-- Run this in Supabase SQL Editor or via `supabase db push`
-- ============================================================================

-- ─── ENUMS ──────────────────────────────────────────────────────────────────

CREATE TYPE public.org_plan AS ENUM ('starter', 'growth', 'enterprise');

CREATE TYPE public.industry_type AS ENUM (
  'retail', 'supermarket', 'pharmacy', 'restaurant', 'wholesale', 'custom'
);

CREATE TYPE public.user_role AS ENUM (
  'super_admin', 'admin', 'manager', 'cashier', 'accountant'
);

CREATE TYPE public.order_status AS ENUM (
  'draft', 'confirmed', 'completed', 'refunded', 'voided'
);

CREATE TYPE public.order_source AS ENUM ('pos', 'online', 'phone');

CREATE TYPE public.payment_method AS ENUM (
  'cash', 'card', 'mobile_money', 'bank_transfer', 'store_credit'
);

CREATE TYPE public.payment_status AS ENUM (
  'pending', 'completed', 'failed', 'refunded'
);

CREATE TYPE public.sync_status AS ENUM ('synced', 'pending', 'conflict');

CREATE TYPE public.adjustment_reason AS ENUM (
  'damage', 'theft', 'count_correction', 'return', 'transfer_in', 'transfer_out', 'received', 'other'
);

-- ─── ORGANISATIONS (Tenant Root) ────────────────────────────────────────────

CREATE TABLE public.organisations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  slug        text UNIQUE NOT NULL,
  plan        public.org_plan NOT NULL DEFAULT 'starter',
  industry    public.industry_type NOT NULL DEFAULT 'retail',
  settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
  features    jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.organisations IS 'Tenant root — each business is an organisation';

-- ─── BRANCHES ───────────────────────────────────────────────────────────────

CREATE TABLE public.branches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name        text NOT NULL,
  address     text,
  phone       text,
  email       text,
  settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.branches IS 'Physical locations/stores within an organisation';

-- ─── PROFILES (extends Supabase auth.users) ─────────────────────────────────

CREATE TABLE public.profiles (
  id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id   uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  first_name  text NOT NULL,
  last_name   text NOT NULL,
  email       text NOT NULL,
  phone       text,
  role        public.user_role NOT NULL DEFAULT 'cashier',
  pin_hash    text,
  avatar_url  text,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.profiles IS 'User profiles with role and org assignment — extends auth.users';

-- ─── CATEGORIES ─────────────────────────────────────────────────────────────

CREATE TABLE public.categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  parent_id   uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  name        text NOT NULL,
  description text,
  sort_order  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ─── PRODUCTS ───────────────────────────────────────────────────────────────

CREATE TABLE public.products (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  category_id     uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  name            text NOT NULL,
  description     text,
  sku             text,
  barcode         text,
  base_price      numeric(12, 4) NOT NULL DEFAULT 0,
  cost_price      numeric(12, 4) NOT NULL DEFAULT 0,
  tax_rate        numeric(5, 4) NOT NULL DEFAULT 0,
  unit            text NOT NULL DEFAULT 'each',
  image_url       text,
  track_inventory boolean NOT NULL DEFAULT true,
  track_expiry    boolean NOT NULL DEFAULT false,
  is_active       boolean NOT NULL DEFAULT true,
  is_favorite     boolean NOT NULL DEFAULT false,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT products_sku_unique UNIQUE (org_id, sku),
  CONSTRAINT products_barcode_unique UNIQUE (org_id, barcode)
);

-- ─── PRODUCT VARIANTS ───────────────────────────────────────────────────────

CREATE TABLE public.product_variants (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id      uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name            text NOT NULL,
  sku             text,
  barcode         text,
  price_adjustment numeric(12, 4) NOT NULL DEFAULT 0,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ─── INVENTORY ──────────────────────────────────────────────────────────────

CREATE TABLE public.inventory (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id      uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  quantity        numeric(12, 4) NOT NULL DEFAULT 0,
  reorder_point   numeric(12, 4) NOT NULL DEFAULT 10,
  reorder_qty     numeric(12, 4) NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inventory_unique UNIQUE (branch_id, product_id, variant_id)
);

-- ─── INVENTORY BATCHES (Pharmacy / Grocery) ─────────────────────────────────

CREATE TABLE public.inventory_batches (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  inventory_id    uuid NOT NULL REFERENCES public.inventory(id) ON DELETE CASCADE,
  batch_number    text NOT NULL,
  quantity        numeric(12, 4) NOT NULL DEFAULT 0,
  expiry_date     date,
  received_at     timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ─── STOCK ADJUSTMENTS ──────────────────────────────────────────────────────

CREATE TABLE public.stock_adjustments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id      uuid REFERENCES public.product_variants(id),
  adjusted_by     uuid NOT NULL REFERENCES public.profiles(id),
  quantity_change  numeric(12, 4) NOT NULL,
  reason          public.adjustment_reason NOT NULL,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ─── CUSTOMERS ──────────────────────────────────────────────────────────────

CREATE TABLE public.customers (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name                text NOT NULL,
  email               text,
  phone               text,
  address             text,
  business_name       text,
  tax_id              text,
  credit_limit        numeric(12, 4) NOT NULL DEFAULT 0,
  outstanding_balance numeric(12, 4) NOT NULL DEFAULT 0,
  loyalty_points      integer NOT NULL DEFAULT 0,
  loyalty_tier        text NOT NULL DEFAULT 'bronze',
  preferred_payment   public.payment_method DEFAULT 'cash',
  tags                text[] NOT NULL DEFAULT '{}',
  notes               text,
  last_purchase_at    timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- ─── ORDERS ─────────────────────────────────────────────────────────────────

CREATE TABLE public.orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES public.branches(id),
  customer_id     uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  cashier_id      uuid NOT NULL REFERENCES public.profiles(id),
  status          public.order_status NOT NULL DEFAULT 'draft',
  source          public.order_source NOT NULL DEFAULT 'pos',
  subtotal        numeric(12, 4) NOT NULL DEFAULT 0,
  discount_amount numeric(12, 4) NOT NULL DEFAULT 0,
  tax_amount      numeric(12, 4) NOT NULL DEFAULT 0,
  total_amount    numeric(12, 4) NOT NULL DEFAULT 0,
  currency        char(3) NOT NULL DEFAULT 'GHS',
  notes           text,
  sync_status     public.sync_status NOT NULL DEFAULT 'synced',
  offline_id      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT orders_offline_id_unique UNIQUE (offline_id)
);

-- ─── ORDER ITEMS ────────────────────────────────────────────────────────────

CREATE TABLE public.order_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES public.products(id),
  variant_id      uuid REFERENCES public.product_variants(id),
  product_name    text NOT NULL,
  quantity        numeric(12, 4) NOT NULL DEFAULT 1,
  unit_price      numeric(12, 4) NOT NULL,
  discount_amount numeric(12, 4) NOT NULL DEFAULT 0,
  tax_amount      numeric(12, 4) NOT NULL DEFAULT 0,
  total_amount    numeric(12, 4) NOT NULL DEFAULT 0,
  notes           text,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ─── PAYMENTS ───────────────────────────────────────────────────────────────

CREATE TABLE public.payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  method          public.payment_method NOT NULL,
  amount          numeric(12, 4) NOT NULL,
  status          public.payment_status NOT NULL DEFAULT 'pending',
  provider_ref    text,
  provider_data   jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ─── SUPPLIERS ──────────────────────────────────────────────────────────────

CREATE TABLE public.suppliers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name            text NOT NULL,
  contact_name    text,
  email           text,
  phone           text,
  address         text,
  payment_terms   text,
  notes           text,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ─── PURCHASE ORDERS ────────────────────────────────────────────────────────

CREATE TABLE public.purchase_orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES public.branches(id),
  supplier_id     uuid NOT NULL REFERENCES public.suppliers(id),
  created_by      uuid NOT NULL REFERENCES public.profiles(id),
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'received', 'cancelled')),
  total_amount    numeric(12, 4) NOT NULL DEFAULT 0,
  notes           text,
  expected_at     timestamptz,
  received_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.purchase_order_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  po_id           uuid NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES public.products(id),
  variant_id      uuid REFERENCES public.product_variants(id),
  quantity        numeric(12, 4) NOT NULL DEFAULT 1,
  unit_cost       numeric(12, 4) NOT NULL DEFAULT 0,
  received_qty    numeric(12, 4) NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ─── PROMOTIONS ─────────────────────────────────────────────────────────────

CREATE TABLE public.promotions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name            text NOT NULL,
  description     text,
  type            text NOT NULL CHECK (type IN ('percentage', 'fixed', 'bogo', 'bundle', 'min_spend')),
  value           numeric(12, 4) NOT NULL DEFAULT 0,
  min_spend       numeric(12, 4),
  max_uses        integer,
  used_count      integer NOT NULL DEFAULT 0,
  stackable       boolean NOT NULL DEFAULT false,
  target_products uuid[] NOT NULL DEFAULT '{}',
  target_categories uuid[] NOT NULL DEFAULT '{}',
  starts_at       timestamptz NOT NULL DEFAULT now(),
  ends_at         timestamptz,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ─── AUDIT LOGS (Immutable) ─────────────────────────────────────────────────

CREATE TABLE public.audit_logs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES public.profiles(id),
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   uuid,
  old_values  jsonb,
  new_values  jsonb,
  ip_address  inet,
  created_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.audit_logs IS 'Immutable audit trail — never update or delete rows';

-- ─── SHIFTS ─────────────────────────────────────────────────────────────────

CREATE TABLE public.shifts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES public.branches(id),
  cashier_id      uuid NOT NULL REFERENCES public.profiles(id),
  opened_at       timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz,
  opening_cash    numeric(12, 4) NOT NULL DEFAULT 0,
  closing_cash    numeric(12, 4),
  expected_cash   numeric(12, 4),
  variance        numeric(12, 4),
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- INDEXES
-- ============================================================================

CREATE INDEX idx_branches_org ON public.branches(org_id);
CREATE INDEX idx_profiles_org ON public.profiles(org_id);
CREATE INDEX idx_profiles_branch ON public.profiles(branch_id);
CREATE INDEX idx_categories_org ON public.categories(org_id);
CREATE INDEX idx_products_org ON public.products(org_id);
CREATE INDEX idx_products_category ON public.products(category_id);
CREATE INDEX idx_products_barcode ON public.products(org_id, barcode);
CREATE INDEX idx_products_active ON public.products(org_id, is_active);
CREATE INDEX idx_product_variants_product ON public.product_variants(product_id);
CREATE INDEX idx_inventory_branch ON public.inventory(branch_id);
CREATE INDEX idx_inventory_product ON public.inventory(product_id);
CREATE INDEX idx_inventory_batches_inv ON public.inventory_batches(inventory_id);
CREATE INDEX idx_inventory_batches_expiry ON public.inventory_batches(expiry_date);
CREATE INDEX idx_customers_org ON public.customers(org_id);
CREATE INDEX idx_customers_phone ON public.customers(org_id, phone);
CREATE INDEX idx_orders_org ON public.orders(org_id);
CREATE INDEX idx_orders_branch ON public.orders(branch_id);
CREATE INDEX idx_orders_cashier ON public.orders(cashier_id);
CREATE INDEX idx_orders_status ON public.orders(org_id, status);
CREATE INDEX idx_orders_created ON public.orders(org_id, created_at DESC);
CREATE INDEX idx_orders_sync ON public.orders(sync_status) WHERE sync_status != 'synced';
CREATE INDEX idx_orders_offline ON public.orders(offline_id) WHERE offline_id IS NOT NULL;
CREATE INDEX idx_order_items_order ON public.order_items(order_id);
CREATE INDEX idx_payments_order ON public.payments(order_id);
CREATE INDEX idx_suppliers_org ON public.suppliers(org_id);
CREATE INDEX idx_purchase_orders_org ON public.purchase_orders(org_id);
CREATE INDEX idx_promotions_org ON public.promotions(org_id);
CREATE INDEX idx_promotions_active ON public.promotions(org_id, is_active) WHERE is_active = true;
CREATE INDEX idx_audit_logs_org ON public.audit_logs(org_id);
CREATE INDEX idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_logs_created ON public.audit_logs(org_id, created_at DESC);
CREATE INDEX idx_shifts_org ON public.shifts(org_id);
CREATE INDEX idx_shifts_cashier ON public.shifts(cashier_id);

-- ============================================================================
-- ROW LEVEL SECURITY
-- ============================================================================

-- Helper function to get tenant_id from JWT
CREATE OR REPLACE FUNCTION public.get_tenant_id()
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT (auth.jwt()->'claims'->>'tenant_id')::uuid;
$$;

-- Helper function to get user role from JWT
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT auth.jwt()->'claims'->>'role';
$$;

-- Enable RLS on all tables
ALTER TABLE public.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;

-- ── RLS Policies: Tenant Isolation ──
-- Pattern: users can only see/modify data belonging to their organisation

-- Organisations: users see only their own org
CREATE POLICY org_select ON public.organisations FOR SELECT USING (id = public.get_tenant_id());
CREATE POLICY org_update ON public.organisations FOR UPDATE USING (id = public.get_tenant_id());

-- Branches
CREATE POLICY branch_select ON public.branches FOR SELECT USING (org_id = public.get_tenant_id());
CREATE POLICY branch_insert ON public.branches FOR INSERT WITH CHECK (org_id = public.get_tenant_id());
CREATE POLICY branch_update ON public.branches FOR UPDATE USING (org_id = public.get_tenant_id());
CREATE POLICY branch_delete ON public.branches FOR DELETE USING (org_id = public.get_tenant_id());

-- Profiles
CREATE POLICY profile_select ON public.profiles FOR SELECT USING (org_id = public.get_tenant_id());
CREATE POLICY profile_insert ON public.profiles FOR INSERT WITH CHECK (org_id = public.get_tenant_id());
CREATE POLICY profile_update ON public.profiles FOR UPDATE USING (org_id = public.get_tenant_id());

-- Categories
CREATE POLICY category_tenant ON public.categories FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Products
CREATE POLICY product_tenant ON public.products FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Product Variants
CREATE POLICY variant_tenant ON public.product_variants FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Inventory
CREATE POLICY inventory_tenant ON public.inventory FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Inventory Batches
CREATE POLICY batch_tenant ON public.inventory_batches FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Stock Adjustments
CREATE POLICY adjustment_tenant ON public.stock_adjustments FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Customers
CREATE POLICY customer_tenant ON public.customers FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Orders
CREATE POLICY order_tenant ON public.orders FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Order Items
CREATE POLICY order_item_tenant ON public.order_items FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Payments
CREATE POLICY payment_tenant ON public.payments FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Suppliers
CREATE POLICY supplier_tenant ON public.suppliers FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Purchase Orders
CREATE POLICY po_tenant ON public.purchase_orders FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Purchase Order Items (via join)
CREATE POLICY po_item_tenant ON public.purchase_order_items FOR ALL
  USING (EXISTS (SELECT 1 FROM public.purchase_orders po WHERE po.id = po_id AND po.org_id = public.get_tenant_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.purchase_orders po WHERE po.id = po_id AND po.org_id = public.get_tenant_id()));

-- Promotions
CREATE POLICY promo_tenant ON public.promotions FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- Audit Logs (read-only for users, insert via triggers)
CREATE POLICY audit_select ON public.audit_logs FOR SELECT USING (org_id = public.get_tenant_id());
CREATE POLICY audit_insert ON public.audit_logs FOR INSERT WITH CHECK (org_id = public.get_tenant_id());

-- Shifts
CREATE POLICY shift_tenant ON public.shifts FOR ALL USING (org_id = public.get_tenant_id()) WITH CHECK (org_id = public.get_tenant_id());

-- ============================================================================
-- CUSTOM JWT HOOK — Adds tenant_id and role to JWT claims
-- ============================================================================

CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
  claims jsonb;
  profile_record RECORD;
BEGIN
  SELECT org_id, role INTO profile_record
  FROM public.profiles
  WHERE id = (event->>'user_id')::uuid;

  IF profile_record IS NOT NULL THEN
    claims := coalesce(event->'claims', '{}'::jsonb);
    claims := jsonb_set(claims, '{tenant_id}', to_jsonb(profile_record.org_id));
    claims := jsonb_set(claims, '{role}', to_jsonb(profile_record.role::text));
    event := jsonb_set(event, '{claims}', claims);
  END IF;

  RETURN event;
END;
$$;

-- ============================================================================
-- UPDATED_AT TRIGGER — Auto-updates updated_at column on row modification
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Apply updated_at trigger to all tables that have the column
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.organisations FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.branches FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.product_variants FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.inventory FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.customers FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.promotions FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- PROFILE AUTO-CREATION — Creates a profile when a new user signs up
-- NOTE: This only creates a bare profile. The org_id is set during onboarding.
-- For the onboarding flow, the register action will:
--   1. Create auth.user (Supabase Auth)
--   2. Create organisation
--   3. Create branch
--   4. Update profile with org_id, branch_id, role='admin'
-- ============================================================================

-- We intentionally do NOT auto-create profiles via trigger here.
-- The onboarding flow handles profile creation with proper org_id assignment.
-- This avoids creating orphan profiles without an organisation.

-- ============================================================================
-- FULL TEXT SEARCH on products (for fast POS search)
-- ============================================================================

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(name, '') || ' ' || coalesce(sku, '') || ' ' || coalesce(barcode, '') || ' ' || coalesce(description, ''))
  ) STORED;

CREATE INDEX idx_products_search ON public.products USING gin(search_vector);
