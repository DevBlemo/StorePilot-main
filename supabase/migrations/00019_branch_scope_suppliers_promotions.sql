-- ============================================================================
-- STOREPILOT — Branch-scope Suppliers + Promotions (Phase B)
-- ─────────────────────────────────────────────────────────────────────────────
-- Adds branch_id to public.suppliers and public.promotions, backfills every
-- existing row to the org's Main Branch (oldest active branch), and indexes
-- the new column.
--
-- RLS stays at the tenant level (consistent with inventory + orders) — the
-- application reads currentBranch from the auth store and filters by
-- branch_id on the way out. Admins/Owners can switch branches via the
-- header switcher; non-admin roles are locked to their home branch by the
-- AuthProvider, so the practical effect matches branch-level isolation
-- without a heavier RLS rewrite.
--
-- Promotions has no UI yet (table only). Adding branch_id now means future
-- promotion features start branch-aware without another migration.
--
-- Audit-side note: migration 00018's triggers will fire on every backfill
-- UPDATE. Each row gets a 'update · suppliers' / 'update · promotions'
-- audit entry attributed to "System" (auth.uid() is null in migration
-- contexts). That's the audit trail of the rescoping itself.
-- ============================================================================

-- ─── 1. Suppliers ────────────────────────────────────────────────────────────

ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id) ON DELETE CASCADE;

-- Backfill: each supplier moves to the oldest active branch in its org.
-- For single-branch orgs this is the Main Branch created by complete_signup.
-- For multi-branch orgs the oldest active branch is the closest stand-in;
-- admins can use a future "copy to branch" action to redistribute.
UPDATE public.suppliers s
SET branch_id = (
  SELECT b.id
  FROM public.branches b
  WHERE b.org_id = s.org_id
    AND b.is_active = true
  ORDER BY b.created_at ASC
  LIMIT 1
)
WHERE s.branch_id IS NULL;

ALTER TABLE public.suppliers
  ALTER COLUMN branch_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_suppliers_branch ON public.suppliers(branch_id);

COMMENT ON COLUMN public.suppliers.branch_id IS
  'Branch that owns this supplier relationship. Each branch maintains its own supplier list — the same vendor at two branches is two rows.';

-- ─── 2. Promotions ───────────────────────────────────────────────────────────

ALTER TABLE public.promotions
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id) ON DELETE CASCADE;

UPDATE public.promotions p
SET branch_id = (
  SELECT b.id
  FROM public.branches b
  WHERE b.org_id = p.org_id
    AND b.is_active = true
  ORDER BY b.created_at ASC
  LIMIT 1
)
WHERE p.branch_id IS NULL;

ALTER TABLE public.promotions
  ALTER COLUMN branch_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_promotions_branch ON public.promotions(branch_id);

COMMENT ON COLUMN public.promotions.branch_id IS
  'Branch this promotion runs at. An "all branches" campaign is created N times, one row per branch — keeps the schema simple and reporting trivial.';
