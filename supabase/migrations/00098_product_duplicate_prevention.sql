-- 00098: Stop the same product being added twice.
--
-- SKU and barcode are no longer used, so a product is identified by its name.
-- Nothing at the database level stopped a second "PILLOW" in the same branch,
-- and duplicates split one product's stock, sales and value across two rows.
--
--   1. product_name_key(): a fingerprint of the name. Capitals, spacing and
--      punctuation don't count, "×" is "x", and "80 x 35" is "80x35".
--      src/lib/products/identity.ts productNameKey() is the same function in
--      the app and must be kept identical to this one.
--   2. products.name_key: that fingerprint, kept up to date by Postgres.
--   3. Clean up the two duplicate pairs that exist today. In each pair one
--      copy has no stock, no sales and no stock history (created in the same
--      second, or twice by an import), so it is archived, not merged. The
--      update only touches a copy that is still empty when this runs.
--   4. The rule: one active product per fingerprint per branch. Archived
--      products are left out, so history is never blocked; restoring one
--      whose name is taken is refused until one of them is renamed.
--   5. One stock row per product per branch. inventory_unique covers
--      (branch, product, variant), but variant is NULL for ordinary products
--      and NULLs never collide, so it never applied to them.
--
-- If another duplicate appears between now and running this, step 4 stops
-- the whole migration with the names, and nothing is changed.

BEGIN;

-- 1 ── Fingerprint ───────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.product_name_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT trim(
    regexp_replace(
      regexp_replace(lower(replace(coalesce(p_name, ''), '×', 'x')), '[^[:alnum:]]+', ' ', 'g'),
      '(\d) ?x ?(?=\d)', '\1x', 'g'
    )
  )
$$;

COMMENT ON FUNCTION public.product_name_key(text) IS
  'Fingerprint of a product name for duplicate detection. Mirrors productNameKey() in src/lib/products/identity.ts.';

-- 2 ── Column ────────────────────────────────────────────────────────────────

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS name_key text
  GENERATED ALWAYS AS (public.product_name_key(name)) STORED;

-- 3 ── Today's duplicates ────────────────────────────────────────────────────

UPDATE public.products p
SET is_active = false,
    metadata = coalesce(p.metadata, '{}'::jsonb) || jsonb_build_object(
      'archived_as_duplicate_of', d.keep_id,
      'archived_reason', 'Empty duplicate of another product with the same name (migration 00098)'
    )
FROM (VALUES
  -- Plush Beddings: 6 PIECE KING EVERG BOX TYPE
  ('500a7965-c572-4597-ba92-374d8ca0d251'::uuid, '9dc90881-2c6d-4357-89f0-dda9bcc9f5e2'::uuid),
  -- TEST BLEMO: 6 PIECE KING EVERG BOX TYPE BEDSHEET
  ('2794917c-7bb8-4bb8-933f-2274954f6d11'::uuid, '6bfb5ad8-c169-4843-a1a5-7f40919affe4'::uuid)
) AS d(drop_id, keep_id)
WHERE p.id = d.drop_id
  AND p.is_active
  AND NOT EXISTS (SELECT 1 FROM public.order_items oi WHERE oi.product_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.stock_adjustments sa WHERE sa.product_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.invoice_items ii WHERE ii.product_id = p.id)
  AND coalesce((SELECT sum(i.quantity) FROM public.inventory i WHERE i.product_id = p.id), 0) = 0;

-- 4 ── One active product per name per branch ───────────────────────────────

DO $$
DECLARE
  v_dupes text;
BEGIN
  SELECT string_agg(format('%s (%s copies)', d.name, d.copies), '; ')
  INTO v_dupes
  FROM (
    SELECT min(name) AS name, count(*) AS copies
    FROM public.products
    WHERE is_active
    GROUP BY org_id, branch_id, name_key
    HAVING count(*) > 1
  ) d;

  IF v_dupes IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate active products still exist, nothing was changed: %', v_dupes;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_products_branch_name_key
  ON public.products (org_id, branch_id, name_key)
  WHERE is_active;

-- 5 ── One stock row per product per branch ─────────────────────────────────

CREATE UNIQUE INDEX IF NOT EXISTS inventory_unique_base_row
  ON public.inventory (branch_id, product_id)
  WHERE variant_id IS NULL;

COMMIT;
