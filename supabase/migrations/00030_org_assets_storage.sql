-- ============================================================================
-- STOREPILOT — Organisation-level asset storage
-- ─────────────────────────────────────────────────────────────────────────────
-- Creates a public-read "org-assets" bucket for org-wide branding files —
-- invoice logos, signature images, etc. Path convention:
--   <org_id>/<kind>/<filename>
-- where <kind> is a free-form folder ("logos", "signatures", "receipts").
--
-- RLS mirrors the products bucket: any authenticated user in the tenant can
-- read/write anything under their own org_id folder; nobody can touch
-- another org's files; public reads remain anonymous so <img src> works
-- inside emails and shared invoice links.
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'org-assets',
  'org-assets',
  true,
  10485760, -- 10 MB — logos and signatures stay small
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'image/avif'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Public read so logos can render anywhere (in customer-facing PDFs, emails,
-- shared links). The bucket is opt-in for branding only — sensitive assets
-- should not live here.
DROP POLICY IF EXISTS "org_assets_public_read" ON storage.objects;
CREATE POLICY "org_assets_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'org-assets');

-- Path's first folder is the org id — gates writes to the caller's tenant.
DROP POLICY IF EXISTS "org_assets_org_insert" ON storage.objects;
CREATE POLICY "org_assets_org_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'org-assets'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "org_assets_org_update" ON storage.objects;
CREATE POLICY "org_assets_org_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'org-assets'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  )
  WITH CHECK (
    bucket_id = 'org-assets'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "org_assets_org_delete" ON storage.objects;
CREATE POLICY "org_assets_org_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'org-assets'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );
