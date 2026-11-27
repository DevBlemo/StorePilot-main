-- ============================================================================
-- STOREPILOT — Product display representation + image storage
-- ─────────────────────────────────────────────────────────────────────────────
-- Adds two columns to public.products that drive how an item is rendered on
-- the POS tile grid:
--   * display_color — hex string (e.g. "#ef4444"). NULL = use default.
--   * display_shape — one of square/circle/scallop/hexagon. NULL = square.
--
-- Plus a public-read "products" storage bucket scoped to the org for image
-- uploads. Path convention: <org_id>/<product_id>/<filename>.
--
-- Column-level back-compat: any row that already has image_url set continues
-- to render the image; otherwise the color+shape representation is shown.
-- ============================================================================

-- ─── 1. Columns on products ────────────────────────────────────────────────

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS display_color text,
  ADD COLUMN IF NOT EXISTS display_shape text;

-- Constrain display_shape to a known set so the UI can switch on it safely.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'products_display_shape_check'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_display_shape_check
      CHECK (display_shape IS NULL OR display_shape IN ('square', 'circle', 'scallop', 'hexagon'));
  END IF;
END $$;

-- Cheap validation — accept either an empty value or a 7-char hex.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'products_display_color_check'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_display_color_check
      CHECK (display_color IS NULL OR display_color ~ '^#[0-9A-Fa-f]{6}$');
  END IF;
END $$;

-- ─── 2. Products storage bucket ────────────────────────────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'products',
  'products',
  true,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ─── 3. RLS policies on the products bucket ────────────────────────────────
-- Path convention: <org_id>/<product_id>/<filename>. The first folder of
-- every object key encodes the org, so foldername[1] is the tenant gate.

DROP POLICY IF EXISTS "products_public_read" ON storage.objects;
CREATE POLICY "products_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'products');

DROP POLICY IF EXISTS "products_org_insert" ON storage.objects;
CREATE POLICY "products_org_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'products'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "products_org_update" ON storage.objects;
CREATE POLICY "products_org_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'products'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  )
  WITH CHECK (
    bucket_id = 'products'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "products_org_delete" ON storage.objects;
CREATE POLICY "products_org_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'products'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );
