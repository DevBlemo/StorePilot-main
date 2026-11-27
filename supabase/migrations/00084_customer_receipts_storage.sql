-- ============================================================================
-- STOREPILOT — Customer receipt PDFs (private bucket, shared by signed link)
-- ─────────────────────────────────────────────────────────────────────────────
-- The till can now hand a customer a real PDF receipt. On a phone or tablet
-- that goes straight into WhatsApp through the OS share sheet and never
-- touches a server. On a desktop, where no share sheet exists, the PDF is
-- uploaded here and a signed link is sent in the message instead.
--
-- Why a separate bucket from `receipts` (00078): that one holds EXPENSE
-- receipts — a shop's own supplier paperwork, readable only inside the org.
-- These are the opposite: documents deliberately handed to a customer who has
-- no account and never will. Same storage service, opposite audience, so they
-- get their own bucket rather than a shared one where one policy mistake
-- would expose the wrong set.
--
-- The bucket stays PRIVATE. Access is by time-limited signed URL, minted per
-- share, so a receipt link cannot be guessed and does not live forever. That
-- matters because a receipt names the customer, what they bought and what
-- they paid.
--
-- Path convention: <org_id>/<order_id>.pdf — the leading folder is what the
-- policies below check, so one tenant can never read or overwrite another's.
-- Re-sharing the same order overwrites in place rather than accumulating
-- copies, which is why upsert is allowed.
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'customer-receipts',
  'customer-receipts',
  false,
  2097152, -- 2 MB. A text-only receipt is a few KB; this is pure headroom.
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

DROP POLICY IF EXISTS "customer_receipts_org_read" ON storage.objects;
CREATE POLICY "customer_receipts_org_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'customer-receipts'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "customer_receipts_org_insert" ON storage.objects;
CREATE POLICY "customer_receipts_org_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'customer-receipts'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

-- Needed for upsert: re-sending a receipt replaces the object rather than
-- piling up a second copy under a new name.
DROP POLICY IF EXISTS "customer_receipts_org_update" ON storage.objects;
CREATE POLICY "customer_receipts_org_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'customer-receipts'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  )
  WITH CHECK (
    bucket_id = 'customer-receipts'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );

DROP POLICY IF EXISTS "customer_receipts_org_delete" ON storage.objects;
CREATE POLICY "customer_receipts_org_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'customer-receipts'
    AND (storage.foldername(name))[1] = public.get_tenant_id()::text
  );
