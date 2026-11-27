-- ============================================================================
-- STOREPILOT — Initial Capability + Plan Seed (Basic / Grow / Advanced / Plus)
-- ─────────────────────────────────────────────────────────────────────────────
-- Populates the capability catalog and the four launch plans. The values
-- below mirror the public pricing matrix (Basic*, Grow, Advanced, Plus).
-- Plan names are labels — every entitlement is data, so admins can later
-- adjust values, add capabilities, or launch new plans entirely from the
-- DB / admin UI without code changes.
--
-- Idempotent: ON CONFLICT DO UPDATE so re-running this migration syncs
-- values (useful when the matrix is tuned during launch).
-- ============================================================================

-- ─── CAPABILITIES ───────────────────────────────────────────────────────────

INSERT INTO public.capabilities (key, label, description, type, category, default_value, quota_period, quota_unit, scope, sort_order) VALUES
  -- Quota: lifetime ceilings on resources the customer accumulates over time.
  ('branches.count',                 'Branches',                       'Maximum number of physical branches/locations.',                                                                                              'quota',  'limits',     '0'::jsonb,    'lifetime',  'branches', 'org',    10),
  ('staff.active',                   'Active staff',                   'Maximum number of active staff accounts (excluding deactivated users).',                                                                       'quota',  'limits',     '0'::jsonb,    'lifetime',  'users',    'org',    20),
  ('products.count',                 'Products',                       'Maximum number of active products in the catalogue.',                                                                                          'quota',  'limits',     '0'::jsonb,    'lifetime',  'products', 'org',    30),
  ('tills.count',                    'Tills / devices',                'Maximum number of registered POS terminals (tills) across all branches.',                                                                       'quota',  'limits',     '0'::jsonb,    'lifetime',  'devices',  'org',    40),

  -- Quota: monthly — rotates on the org''s billing anchor day.
  ('invoices.monthly',               'Invoices per month',             'Number of customer invoices that can be generated per billing cycle.',                                                                          'quota',  'invoicing',  '0'::jsonb,    'monthly',   'invoices', 'org',    50),

  -- Booleans: simple feature gates.
  ('receipts.email',                 'Email receipts',                 'Email a copy of the receipt to the customer at sale time.',                                                                                    'boolean','sales',      'false'::jsonb, NULL,      NULL,       'org',    100),
  ('reports.full_export',            'Full reports + unlimited CSV',   'Unrestricted reports plus unlimited 30-day CSV export. Without this, reports run with limited windows and exports.',                            'boolean','reporting',  'false'::jsonb, NULL,      NULL,       'org',    110),
  ('inventory.stocktake',            'Stocktakes',                     'Run periodic stocktakes (full or partial counts) and reconcile variances.',                                                                     'boolean','inventory',  'false'::jsonb, NULL,      NULL,       'org',    120),
  ('inventory.purchase_orders',      'Purchase orders',                'Create purchase orders, receive goods, and reconcile against supplier deliveries.',                                                            'boolean','inventory',  'false'::jsonb, NULL,      NULL,       'org',    130),
  ('loyalty.program',                'Loyalty program',                'Points-based or stamp-card customer loyalty program.',                                                                                          'boolean','customers',  'false'::jsonb, NULL,      NULL,       'org',    140),
  ('invoicing.quotations',           'Quotations',                     'Create quotations and convert them to invoices.',                                                                                                'boolean','invoicing',  'false'::jsonb, NULL,      NULL,       'org',    150),
  ('invoicing.custom_template',      'Custom invoice template',        'Customise the per-org invoice template (logo, colours, terms).',                                                                                'boolean','invoicing',  'false'::jsonb, NULL,      NULL,       'org',    160),
  ('invoicing.whatsapp_send',        'WhatsApp invoice send',          'Send invoices to customers over WhatsApp.',                                                                                                      'boolean','invoicing',  'false'::jsonb, NULL,      NULL,       'org',    170),
  ('reporting.vat_gra',              'GRA-ready VAT report',           'Generate Ghana Revenue Authority compliant VAT reports.',                                                                                        'boolean','reporting',  'false'::jsonb, NULL,      NULL,       'org',    180),
  ('inventory.branch_transfers',     'Branch transfers',               'Move stock between branches with full transfer documents.',                                                                                      'boolean','inventory',  'false'::jsonb, NULL,      NULL,       'org',    190),
  ('production.bom',                 'Production / Bill of Materials', 'Define recipes/BOMs and produce manufactured items that consume components.',                                                                  'boolean','operations', 'false'::jsonb, NULL,      NULL,       'org',    200),
  ('dining.tables_kds',              'Tables / KDS / dining options',  'Restaurant features: table management, kitchen display system, dining session flows.',                                                          'boolean','operations', 'false'::jsonb, NULL,      NULL,       'org',    210),
  ('invoicing.recurring',            'Recurring invoices + WhatsApp blasts', 'Schedule recurring invoices and bulk WhatsApp blasts.',                                                                                  'boolean','invoicing',  'false'::jsonb, NULL,      NULL,       'org',    220),
  ('inventory.valuation_heatmap',    'Inventory valuation + workload heatmap', 'Real-time inventory valuation reports and operational workload heatmap.',                                                              'boolean','reporting',  'false'::jsonb, NULL,      NULL,       'org',    230),
  ('forecasting.ai',                 'AI forecasting',                 'AI-driven demand forecasting and re-order suggestions.',                                                                                         'boolean','reporting',  'false'::jsonb, NULL,      NULL,       'org',    240),
  ('multi_currency',                 'Multi-currency',                 'Support sales, costs, and reporting in multiple currencies.',                                                                                    'boolean','platform',   'false'::jsonb, NULL,      NULL,       'org',    250),
  ('whitelabel.custom_domain',       'White-label / custom domain',    'Serve the back-office on a customer-owned domain with their own branding.',                                                                     'boolean','platform',   'false'::jsonb, NULL,      NULL,       'org',    260),

  -- Enums: tiered access where the granted value matters, not just on/off.
  ('api.access',                     'API access',                     'Level of programmatic API access available.',                                                                                                    'enum',   'platform',   '"none"'::jsonb, NULL,    NULL,       'org',    300),
  ('support.tier',                   'Support tier',                   'Customer support service level.',                                                                                                                'enum',   'platform',   '"email"'::jsonb, NULL,   NULL,       'org',    310)
ON CONFLICT (key) DO UPDATE SET
  label = EXCLUDED.label,
  description = EXCLUDED.description,
  type = EXCLUDED.type,
  category = EXCLUDED.category,
  default_value = EXCLUDED.default_value,
  quota_period = EXCLUDED.quota_period,
  quota_unit = EXCLUDED.quota_unit,
  scope = EXCLUDED.scope,
  sort_order = EXCLUDED.sort_order;

-- ─── ENUM VALUES ────────────────────────────────────────────────────────────

INSERT INTO public.capability_enum_values (capability_key, value, label, rank) VALUES
  ('api.access', 'none', 'No API access',  0),
  ('api.access', 'read', 'Read-only',      10),
  ('api.access', 'full', 'Full read/write', 20),
  ('support.tier', 'email',         'Email',                 0),
  ('support.tier', 'email_chat',    'Email + Chat',          10),
  ('support.tier', 'phone',         'Phone',                 20),
  ('support.tier', 'dedicated_csm', 'Dedicated CSM',         30)
ON CONFLICT (capability_key, value) DO UPDATE SET
  label = EXCLUDED.label,
  rank = EXCLUDED.rank;

-- ─── PLANS ──────────────────────────────────────────────────────────────────
-- Pricing intentionally NULL — admins set monthly_price_cents / yearly_price_cents
-- via the management UI (or future SQL). Names and ordering are seeded so
-- the upgrade picker has something to render at first boot.

INSERT INTO public.plans (code, label, description, sort_order, is_public, trial_days, currency) VALUES
  ('basic',    'Basic',    'For solo merchants getting started. Limited usage with a single till.',                  10, true, 14, 'GHS'),
  ('grow',     'Grow',     'For growing shops that need invoicing, loyalty, and full reporting.',                    20, true, 14, 'GHS'),
  ('advanced', 'Advanced', 'For multi-branch businesses needing transfers, production, and dining workflows.',       30, true, 14, 'GHS'),
  ('plus',     'Plus',     'Full-fat enterprise plan: AI forecasting, multi-currency, white-label, dedicated CSM.',   40, true, 14, 'GHS')
ON CONFLICT (code) DO UPDATE SET
  label = EXCLUDED.label,
  description = EXCLUDED.description,
  sort_order = EXCLUDED.sort_order,
  is_public = EXCLUDED.is_public,
  trial_days = EXCLUDED.trial_days,
  currency = EXCLUDED.currency;

-- ─── PLAN ↔ CAPABILITY MATRIX ───────────────────────────────────────────────
-- Mirrors the public pricing matrix exactly. Quotas use -1 for unlimited.
-- Booleans use true/false. Enums use the value strings registered above.

WITH plan_ids AS (
  SELECT
    (SELECT id FROM public.plans WHERE code = 'basic')    AS basic,
    (SELECT id FROM public.plans WHERE code = 'grow')     AS grow,
    (SELECT id FROM public.plans WHERE code = 'advanced') AS advanced,
    (SELECT id FROM public.plans WHERE code = 'plus')     AS plus
)
INSERT INTO public.plan_capabilities (plan_id, capability_key, value)
SELECT plan_id, capability_key, value FROM (
  VALUES
  -- (capability_key, basic, grow, advanced, plus)
  ('branches.count',              '1'::jsonb,  '1'::jsonb,    '5'::jsonb,    '-1'::jsonb),
  ('staff.active',                '5'::jsonb,  '10'::jsonb,   '30'::jsonb,   '-1'::jsonb),
  ('products.count',              '1500'::jsonb, '5000'::jsonb, '20000'::jsonb, '-1'::jsonb),
  ('tills.count',                 '1'::jsonb,  '3'::jsonb,    '10'::jsonb,   '-1'::jsonb),
  ('invoices.monthly',            '25'::jsonb, '-1'::jsonb,   '-1'::jsonb,   '-1'::jsonb),
  ('receipts.email',              'true'::jsonb,  'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('reports.full_export',         'false'::jsonb, 'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('inventory.stocktake',         'false'::jsonb, 'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('inventory.purchase_orders',   'false'::jsonb, 'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('loyalty.program',             'false'::jsonb, 'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('invoicing.quotations',        'false'::jsonb, 'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('invoicing.custom_template',   'false'::jsonb, 'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('invoicing.whatsapp_send',     'false'::jsonb, 'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('reporting.vat_gra',           'false'::jsonb, 'true'::jsonb,  'true'::jsonb,  'true'::jsonb),
  ('inventory.branch_transfers',  'false'::jsonb, 'false'::jsonb, 'true'::jsonb,  'true'::jsonb),
  ('production.bom',              'false'::jsonb, 'false'::jsonb, 'true'::jsonb,  'true'::jsonb),
  ('dining.tables_kds',           'false'::jsonb, 'false'::jsonb, 'true'::jsonb,  'true'::jsonb),
  ('invoicing.recurring',         'false'::jsonb, 'false'::jsonb, 'true'::jsonb,  'true'::jsonb),
  ('inventory.valuation_heatmap', 'false'::jsonb, 'false'::jsonb, 'true'::jsonb,  'true'::jsonb),
  ('forecasting.ai',              'false'::jsonb, 'false'::jsonb, 'false'::jsonb, 'true'::jsonb),
  ('multi_currency',              'false'::jsonb, 'false'::jsonb, 'false'::jsonb, 'true'::jsonb),
  ('whitelabel.custom_domain',    'false'::jsonb, 'false'::jsonb, 'false'::jsonb, 'true'::jsonb),
  ('api.access',                  '"none"'::jsonb, '"none"'::jsonb, '"read"'::jsonb, '"full"'::jsonb),
  ('support.tier',                '"email"'::jsonb, '"email_chat"'::jsonb, '"phone"'::jsonb, '"dedicated_csm"'::jsonb)
) AS m(capability_key, basic_v, grow_v, advanced_v, plus_v)
CROSS JOIN plan_ids
CROSS JOIN LATERAL (
  VALUES
    (plan_ids.basic,    m.basic_v),
    (plan_ids.grow,     m.grow_v),
    (plan_ids.advanced, m.advanced_v),
    (plan_ids.plus,     m.plus_v)
) AS p(plan_id, value)
WHERE plan_id IS NOT NULL
ON CONFLICT (plan_id, capability_key) DO UPDATE SET
  value = EXCLUDED.value,
  updated_at = now();
