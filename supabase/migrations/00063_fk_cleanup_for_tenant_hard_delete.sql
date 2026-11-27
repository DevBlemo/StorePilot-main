-- ============================================================================
-- STOREPILOT — FK cleanup so tenant hard-delete cascades cleanly
-- ─────────────────────────────────────────────────────────────────────────────
-- The original schema (00001 + 00024 + 00025 + 00026 + 00029) declared
-- many FK constraints to public.products and public.profiles without an
-- explicit ON DELETE action — which defaults to NO ACTION. That blocks
-- tenant cascade deletion: when DELETE FROM organisations cascades into
-- products and profiles, those rows can't be removed because line items,
-- shifts, cash movements, etc. still point at them via NO ACTION FKs.
--
-- We fix all of them in one migration:
--
--   FK → public.products  ⇒  ON DELETE CASCADE
--       Line items, inventory, transfers etc. die with their product.
--       Normal-ops "delete a single product" should already be rare
--       (use soft-delete / archive); the cascade is the correct semantic
--       when it does happen.
--
--   FK → public.profiles  ⇒  ON DELETE SET NULL (+ make column nullable)
--       Actor columns (cashier_id, created_by, adjusted_by) preserve the
--       row when the person's profile is removed — the action is still
--       in the audit/history, just attributed to "(deleted)". Display
--       code coalesces.
--
-- The product changes are CASCADE rather than SET NULL because line items
-- without a product are semantically broken (you can't price or sum an
-- order line whose product is gone). Better to drop the line entirely.
--
-- Idempotent: every ALTER uses DROP CONSTRAINT IF EXISTS / ALTER COLUMN
-- DROP NOT NULL which are safe on re-run.
-- ============================================================================

-- ─── Products refs → CASCADE ────────────────────────────────────────────────

ALTER TABLE public.order_items
  DROP CONSTRAINT IF EXISTS order_items_product_id_fkey,
  ADD  CONSTRAINT order_items_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE public.purchase_order_items
  DROP CONSTRAINT IF EXISTS purchase_order_items_product_id_fkey,
  ADD  CONSTRAINT purchase_order_items_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE public.transfer_order_items
  DROP CONSTRAINT IF EXISTS transfer_order_items_product_id_fkey,
  ADD  CONSTRAINT transfer_order_items_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE public.stock_take_items
  DROP CONSTRAINT IF EXISTS stock_take_items_product_id_fkey,
  ADD  CONSTRAINT stock_take_items_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE public.production_recipe_items
  DROP CONSTRAINT IF EXISTS production_recipe_items_product_id_fkey,
  ADD  CONSTRAINT production_recipe_items_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

-- production_batches → production_recipes: CASCADE so a recipe delete
-- (or org cascade) drops its batches.
ALTER TABLE public.production_batches
  DROP CONSTRAINT IF EXISTS production_batches_recipe_id_fkey,
  ADD  CONSTRAINT production_batches_recipe_id_fkey
    FOREIGN KEY (recipe_id) REFERENCES public.production_recipes(id) ON DELETE CASCADE;

-- ─── Profile refs → SET NULL, with NOT NULL dropped where present ────────────

-- stock_adjustments.adjusted_by
ALTER TABLE public.stock_adjustments ALTER COLUMN adjusted_by DROP NOT NULL;
ALTER TABLE public.stock_adjustments
  DROP CONSTRAINT IF EXISTS stock_adjustments_adjusted_by_fkey,
  ADD  CONSTRAINT stock_adjustments_adjusted_by_fkey
    FOREIGN KEY (adjusted_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- orders.cashier_id
ALTER TABLE public.orders ALTER COLUMN cashier_id DROP NOT NULL;
ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_cashier_id_fkey,
  ADD  CONSTRAINT orders_cashier_id_fkey
    FOREIGN KEY (cashier_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- purchase_orders.created_by
ALTER TABLE public.purchase_orders ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE public.purchase_orders
  DROP CONSTRAINT IF EXISTS purchase_orders_created_by_fkey,
  ADD  CONSTRAINT purchase_orders_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- shifts.cashier_id
ALTER TABLE public.shifts ALTER COLUMN cashier_id DROP NOT NULL;
ALTER TABLE public.shifts
  DROP CONSTRAINT IF EXISTS shifts_cashier_id_fkey,
  ADD  CONSTRAINT shifts_cashier_id_fkey
    FOREIGN KEY (cashier_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- cash_movements.recorded_by
ALTER TABLE public.cash_movements ALTER COLUMN recorded_by DROP NOT NULL;
ALTER TABLE public.cash_movements
  DROP CONSTRAINT IF EXISTS cash_movements_recorded_by_fkey,
  ADD  CONSTRAINT cash_movements_recorded_by_fkey
    FOREIGN KEY (recorded_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- transfer_orders.created_by / shipped_by / received_by
ALTER TABLE public.transfer_orders ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE public.transfer_orders
  DROP CONSTRAINT IF EXISTS transfer_orders_created_by_fkey,
  ADD  CONSTRAINT transfer_orders_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.transfer_orders
  DROP CONSTRAINT IF EXISTS transfer_orders_shipped_by_fkey,
  ADD  CONSTRAINT transfer_orders_shipped_by_fkey
    FOREIGN KEY (shipped_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.transfer_orders
  DROP CONSTRAINT IF EXISTS transfer_orders_received_by_fkey,
  ADD  CONSTRAINT transfer_orders_received_by_fkey
    FOREIGN KEY (received_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- stock_takes.created_by / submitted_by
ALTER TABLE public.stock_takes ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE public.stock_takes
  DROP CONSTRAINT IF EXISTS stock_takes_created_by_fkey,
  ADD  CONSTRAINT stock_takes_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.stock_takes
  DROP CONSTRAINT IF EXISTS stock_takes_submitted_by_fkey,
  ADD  CONSTRAINT stock_takes_submitted_by_fkey
    FOREIGN KEY (submitted_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- production_batches.produced_by
ALTER TABLE public.production_batches ALTER COLUMN produced_by DROP NOT NULL;
ALTER TABLE public.production_batches
  DROP CONSTRAINT IF EXISTS production_batches_produced_by_fkey,
  ADD  CONSTRAINT production_batches_produced_by_fkey
    FOREIGN KEY (produced_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- time_clock_entries.employee_id / manual_by
ALTER TABLE public.time_clock_entries ALTER COLUMN employee_id DROP NOT NULL;
ALTER TABLE public.time_clock_entries
  DROP CONSTRAINT IF EXISTS time_clock_entries_employee_id_fkey,
  ADD  CONSTRAINT time_clock_entries_employee_id_fkey
    FOREIGN KEY (employee_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.time_clock_entries
  DROP CONSTRAINT IF EXISTS time_clock_entries_manual_by_fkey,
  ADD  CONSTRAINT time_clock_entries_manual_by_fkey
    FOREIGN KEY (manual_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- loyalty_ledger.created_by (already nullable)
ALTER TABLE public.loyalty_ledger
  DROP CONSTRAINT IF EXISTS loyalty_ledger_created_by_fkey,
  ADD  CONSTRAINT loyalty_ledger_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- invoices.created_by / cancelled_by (already nullable)
ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_created_by_fkey,
  ADD  CONSTRAINT invoices_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_cancelled_by_fkey,
  ADD  CONSTRAINT invoices_cancelled_by_fkey
    FOREIGN KEY (cancelled_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- invoice_payments.recorded_by (already nullable)
ALTER TABLE public.invoice_payments
  DROP CONSTRAINT IF EXISTS invoice_payments_recorded_by_fkey,
  ADD  CONSTRAINT invoice_payments_recorded_by_fkey
    FOREIGN KEY (recorded_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
