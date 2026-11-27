-- ============================================================================
-- STOREPILOT — Branch-scope categories, products, audit_logs
-- ─────────────────────────────────────────────────────────────────────────────
-- Promotes three tables from org-scoped to (org + branch)-scoped.
--
--   categories   — branch_id NOT NULL after backfill
--   products     — branch_id NOT NULL after backfill
--   audit_logs   — branch_id NULLABLE (org-wide events stay NULL)
--
-- NOTE: promotions was already branch-scoped by migration 00019. It was
-- mentioned in the original ask but no work is needed here — its
-- branch_id is already NOT NULL with backfilled values.
--
-- Backfill strategy: duplicate existing rows to every active branch in the
-- org, keeping the original row pinned to the "home" branch (first active
-- by created_at). FKs that point at the duplicated tables get remapped
-- inside the new copies so each branch's data references its own copies:
--
--   categories.parent_id      — remapped per branch
--   products.category_id      — remapped to the branch's category copy
--
-- order_items.product_id and similar OUTSIDE-TABLE FKs are NOT remapped —
-- historical orders keep pointing at the original row (now living in the
-- home branch), which is fine for audit purposes even if the order was
-- placed at a different branch pre-migration.
--
-- RLS is unchanged: org-visibility stays the same (every branch in the
-- org can read every other branch's catalog). Branch-level filtering
-- happens in application code on the read path.
--
-- Idempotent: re-running detects the existing branch_id column and
-- skips the duplication phase if any rows already carry a non-null
-- branch_id (= migration ran before).
-- ============================================================================

-- ─── 1. ADD COLUMNS ─────────────────────────────────────────────────────────

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS branch_id uuid
  REFERENCES public.branches(id) ON DELETE CASCADE;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS branch_id uuid
  REFERENCES public.branches(id) ON DELETE CASCADE;

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS branch_id uuid
  REFERENCES public.branches(id) ON DELETE SET NULL;

-- (promotions.branch_id already exists from migration 00019)

-- ─── 2. BACKFILL VIA DUPLICATION ────────────────────────────────────────────

DO $$
DECLARE
  v_already_ran boolean;
  v_org RECORD;
  v_home_branch_id uuid;
  v_other_branch RECORD;
BEGIN
  -- Idempotency guard: if any product already carries a branch_id, assume
  -- the backfill ran in a previous attempt and skip. Re-running the DO
  -- block would create another set of duplicates.
  SELECT EXISTS (SELECT 1 FROM public.products WHERE branch_id IS NOT NULL)
  INTO v_already_ran;

  IF v_already_ran THEN
    RAISE NOTICE 'branch_id backfill appears to have run already (products has non-null branch_id rows). Skipping.';
    RETURN;
  END IF;

  -- Per-org-iteration mapping tables. Created inside the block so they
  -- live for the whole DO body and get dropped on COMMIT.
  CREATE TEMP TABLE IF NOT EXISTS _category_copy_map (
    source_id uuid NOT NULL,
    target_branch_id uuid NOT NULL,
    new_id uuid NOT NULL,
    PRIMARY KEY (source_id, target_branch_id)
  ) ON COMMIT DROP;

  CREATE TEMP TABLE IF NOT EXISTS _product_copy_map (
    source_id uuid NOT NULL,
    target_branch_id uuid NOT NULL,
    new_id uuid NOT NULL,
    PRIMARY KEY (source_id, target_branch_id)
  ) ON COMMIT DROP;

  FOR v_org IN SELECT id FROM public.organisations LOOP
    -- Pick the home branch — first active branch by created_at.
    SELECT id INTO v_home_branch_id
    FROM public.branches
    WHERE org_id = v_org.id AND is_active = true
    ORDER BY created_at ASC
    LIMIT 1;

    -- Orgs without active branches: pin rows to NULL for now. They'll
    -- be unable to create new catalog rows (NOT NULL constraint below)
    -- until they create a branch. This is rare — branches are auto-
    -- created at signup.
    CONTINUE WHEN v_home_branch_id IS NULL;

    -- Assign every existing org-scoped row to the home branch.
    UPDATE public.categories SET branch_id = v_home_branch_id
      WHERE org_id = v_org.id AND branch_id IS NULL;
    UPDATE public.products SET branch_id = v_home_branch_id
      WHERE org_id = v_org.id AND branch_id IS NULL;

    -- audit_logs stay assigned to the home branch where possible. Future
    -- audit events can leave branch_id NULL for org-wide actions.
    UPDATE public.audit_logs SET branch_id = v_home_branch_id
      WHERE org_id = v_org.id AND branch_id IS NULL;

    -- For each OTHER active branch in the org, clone the catalog.
    FOR v_other_branch IN
      SELECT id FROM public.branches
      WHERE org_id = v_org.id AND is_active = true AND id <> v_home_branch_id
      ORDER BY created_at ASC
    LOOP
      ----------------------------------------------------------------------
      -- CATEGORIES
      ----------------------------------------------------------------------
      INSERT INTO _category_copy_map (source_id, target_branch_id, new_id)
      SELECT id, v_other_branch.id, gen_random_uuid()
      FROM public.categories
      WHERE org_id = v_org.id AND branch_id = v_home_branch_id;

      INSERT INTO public.categories (
        id, org_id, parent_id, name, description, sort_order, is_active,
        created_at, updated_at, branch_id
      )
      SELECT
        m.new_id,
        c.org_id,
        -- Remap parent_id to the branch-local parent copy. NULL when
        -- parent_id was NULL or the parent wasn't copied (shouldn't
        -- happen within the same org but the LEFT JOIN is defensive).
        parent_m.new_id,
        c.name,
        c.description,
        c.sort_order,
        c.is_active,
        now(),
        now(),
        v_other_branch.id
      FROM public.categories c
      JOIN _category_copy_map m
        ON m.source_id = c.id AND m.target_branch_id = v_other_branch.id
      LEFT JOIN _category_copy_map parent_m
        ON parent_m.source_id = c.parent_id
        AND parent_m.target_branch_id = v_other_branch.id
      WHERE c.org_id = v_org.id AND c.branch_id = v_home_branch_id;

      ----------------------------------------------------------------------
      -- PRODUCTS
      ----------------------------------------------------------------------
      INSERT INTO _product_copy_map (source_id, target_branch_id, new_id)
      SELECT id, v_other_branch.id, gen_random_uuid()
      FROM public.products
      WHERE org_id = v_org.id AND branch_id = v_home_branch_id;

      INSERT INTO public.products (
        id, org_id, category_id, name, description, sku, barcode,
        base_price, cost_price, tax_rate, unit, image_url,
        track_inventory, track_expiry, is_active,
        created_at, updated_at, branch_id
      )
      SELECT
        m.new_id,
        p.org_id,
        cat_m.new_id,                      -- remapped category_id
        p.name, p.description, p.sku, p.barcode,
        p.base_price, p.cost_price, p.tax_rate, p.unit, p.image_url,
        p.track_inventory, p.track_expiry, p.is_active,
        now(), now(),
        v_other_branch.id
      FROM public.products p
      JOIN _product_copy_map m
        ON m.source_id = p.id AND m.target_branch_id = v_other_branch.id
      LEFT JOIN _category_copy_map cat_m
        ON cat_m.source_id = p.category_id
        AND cat_m.target_branch_id = v_other_branch.id
      WHERE p.org_id = v_org.id AND p.branch_id = v_home_branch_id;

      -- Clean up the maps before the next branch iteration so the next
      -- per-branch INSERTs see only their own mappings.
      DELETE FROM _category_copy_map WHERE target_branch_id = v_other_branch.id;
      DELETE FROM _product_copy_map WHERE target_branch_id = v_other_branch.id;
    END LOOP;
  END LOOP;

  RAISE NOTICE 'Branch-scope backfill complete.';
END $$;

-- ─── 3. NOT NULL CONSTRAINTS ────────────────────────────────────────────────
-- Only applied to the three "real" catalog tables. audit_logs stays
-- nullable so org-wide events can land without a branch.
--
-- These will fail if any org-with-rows has zero active branches AND
-- those rows weren't backfilled. In practice every signed-up org has
-- at least one branch (created at onboarding), so this should be safe.

DO $$
DECLARE
  v_null_categories int;
  v_null_products int;
BEGIN
  SELECT count(*) INTO v_null_categories
  FROM public.categories WHERE branch_id IS NULL;

  SELECT count(*) INTO v_null_products
  FROM public.products WHERE branch_id IS NULL;

  IF v_null_categories > 0 OR v_null_products > 0 THEN
    RAISE WARNING
      'Skipping NOT NULL on branch_id — orphan rows still exist (categories=%, products=%). Fix those rows (assign a branch or delete) then run the ALTER TABLE statements at the bottom of this migration manually.',
      v_null_categories, v_null_products;
  ELSE
    EXECUTE 'ALTER TABLE public.categories ALTER COLUMN branch_id SET NOT NULL';
    EXECUTE 'ALTER TABLE public.products ALTER COLUMN branch_id SET NOT NULL';
  END IF;
END $$;

-- ─── 4. INDEXES ─────────────────────────────────────────────────────────────
-- Composite (org_id, branch_id) is what most queries will filter on; the
-- plain branch_id indexes help cascades and rare branch-only lookups.

CREATE INDEX IF NOT EXISTS idx_categories_org_branch ON public.categories(org_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_products_org_branch ON public.products(org_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_branch
  ON public.audit_logs(org_id, branch_id) WHERE branch_id IS NOT NULL;

-- ─── 5. UPDATE count_lifetime_quota FOR PRODUCTS ────────────────────────────
-- Products are now duplicated per branch. The `products.count` capability
-- still measures the org-total but must count *distinct* products, not
-- raw rows, so a customer with 1,000 products across 5 branches still
-- registers as 1,000 — not 5,000 — toward their quota.
--
-- Distinctness key: sku first (when present), else lower(name). Matches
-- the dedup logic in the bulk import action.

CREATE OR REPLACE FUNCTION public.count_lifetime_quota(
  p_org_id uuid,
  p_capability_key text
) RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count bigint;
BEGIN
  CASE p_capability_key
    WHEN 'branches.count' THEN
      SELECT count(*) INTO v_count
      FROM public.branches
      WHERE org_id = p_org_id AND is_active = true;
    WHEN 'staff.active' THEN
      SELECT count(*) INTO v_count
      FROM public.profiles
      WHERE org_id = p_org_id AND is_active = true;
    WHEN 'products.count' THEN
      -- Count distinct products across all branches in the org.
      SELECT count(DISTINCT COALESCE(NULLIF(sku, ''), lower(name))) INTO v_count
      FROM public.products
      WHERE org_id = p_org_id AND is_active = true;
    WHEN 'tills.count' THEN
      SELECT count(DISTINCT pds.user_id) INTO v_count
      FROM public.pos_device_sessions pds
      JOIN public.profiles p ON p.id = pds.user_id
      WHERE p.org_id = p_org_id;
    ELSE
      RETURN 0;
  END CASE;

  RETURN COALESCE(v_count, 0);
END;
$$;
