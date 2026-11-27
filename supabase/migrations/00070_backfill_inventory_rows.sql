-- ============================================================================
-- STOREPILOT — Backfill inventory rows for tracked products
-- ─────────────────────────────────────────────────────────────────────────────
-- Bug: creating a product never created its `inventory` row — the row was
-- only born on the first manual Stock Adjustment. Until then a tracked
-- product was invisible on the Inventory page, and checkout silently
-- skipped stock decrementing for it (Step 5 no-ops when no row exists).
--
-- The app now creates the row at product creation / import / track-toggle
-- (src/lib/products/actions.ts, src/hooks/use-products.ts). This migration
-- sweeps up every existing tracked product that still has no stock record,
-- starting it at quantity 0 — merchants then set real counts via a Stock
-- Adjustment (we never invent on-hand quantities).
--
-- Note: the inventory UNIQUE(branch_id, product_id, variant_id) constraint
-- does not deduplicate NULL variant_ids, so NOT EXISTS does the guarding.
-- Idempotent.
-- ============================================================================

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
