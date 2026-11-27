-- ============================================================================
-- STOREPILOT — Enable stock tracking on import-created products
-- ─────────────────────────────────────────────────────────────────────────────
-- Bug: products auto-created by the Excel sales import were inserted with
-- track_inventory = false, so they never appeared in Inventory, Low Stock,
-- or Out of Stock. Every other creation path (manual create, product CSV
-- import) defaults to tracked. The app now creates them tracked too
-- (src/lib/sales/import/actions.ts); this migration flips the ones already
-- created by the old behaviour.
--
-- Scope: only products the import itself stamped (metadata.created_by_import)
-- that are still untracked — a merchant who later disabled tracking on some
-- other product is untouched. Counts start at 0; merchants set real counts
-- via a Stock Adjustment (we never invent on-hand quantities).
-- Idempotent.
-- ============================================================================

UPDATE public.products
SET track_inventory = true
WHERE (metadata ->> 'created_by_import') = 'true'
  AND NOT track_inventory;

-- Same sweep as 00070: every tracked product must have its inventory row,
-- including the ones just flipped. The inventory UNIQUE constraint does not
-- deduplicate NULL variant_ids, so NOT EXISTS does the guarding.
INSERT INTO public.inventory (org_id, branch_id, product_id, quantity, reorder_qty)
SELECT p.org_id, p.branch_id, p.id, 0, 0
FROM public.products p
WHERE p.track_inventory
  AND p.is_active
  AND p.branch_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.inventory i
    WHERE i.branch_id = p.branch_id
      AND i.product_id = p.id
      AND i.variant_id IS NULL
  );
