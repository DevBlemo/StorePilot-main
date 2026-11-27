-- ============================================================================
-- STOREPILOT — Stocktake scope fixes
-- ─────────────────────────────────────────────────────────────────────────────
-- Two problems with start_stock_take:
--
-- 1. Products with no category could never be included in a category-scoped
--    stocktake (the filter is a strict `category_id = p_category_id`), and
--    imported products are created uncategorised. New p_uncategorised flag
--    seeds exactly those products.
--
-- 2. A scope that matched nothing created an empty draft and the UI opened
--    it silently ("0/0 counted", search finds nothing). Now a zero-line
--    stocktake is deleted before returning and stock_take_id comes back
--    NULL, so the client can say "nothing matched this scope" instead.
--
-- The old 3-arg signature is dropped first — leaving it in place would give
-- PostgREST two candidate overloads and make RPC resolution ambiguous.
-- ============================================================================

DROP FUNCTION IF EXISTS public.start_stock_take(uuid, uuid, text);

CREATE OR REPLACE FUNCTION public.start_stock_take(
  p_branch_id uuid,
  p_category_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_uncategorised boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
  v_take_id uuid;
  v_count int := 0;
BEGIN
  v_caller := auth.uid();
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT org_id INTO v_caller_org FROM public.profiles WHERE id = v_caller;
  IF v_caller_org IS NULL THEN RAISE EXCEPTION 'Caller has no profile'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.branches WHERE id = p_branch_id AND org_id = v_caller_org
  ) THEN
    RAISE EXCEPTION 'Branch not found in your organisation';
  END IF;

  INSERT INTO public.stock_takes (
    org_id, branch_id, category_id, created_by, notes
  ) VALUES (
    v_caller_org, p_branch_id,
    CASE WHEN p_uncategorised THEN NULL ELSE p_category_id END,
    v_caller, p_notes
  )
  RETURNING id INTO v_take_id;

  -- Snapshot expected qty from current inventory.
  INSERT INTO public.stock_take_items (
    stock_take_id, product_id, variant_id, expected_qty
  )
  SELECT v_take_id, i.product_id, i.variant_id, i.quantity
  FROM public.inventory i
  JOIN public.products p ON p.id = i.product_id
  WHERE i.branch_id = p_branch_id
    AND p.org_id = v_caller_org
    AND p.is_active = true
    AND (
      CASE
        WHEN p_uncategorised THEN p.category_id IS NULL
        WHEN p_category_id IS NOT NULL THEN p.category_id = p_category_id
        ELSE true
      END
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;

  -- Nothing matched: don't leave an empty draft behind. The UI explains and
  -- lets the user pick a wider scope instead.
  IF v_count = 0 THEN
    DELETE FROM public.stock_takes WHERE id = v_take_id;
    v_take_id := NULL;
  END IF;

  RETURN jsonb_build_object(
    'stock_take_id', v_take_id,
    'lines_seeded', v_count
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.start_stock_take(uuid, uuid, text, boolean) TO authenticated;
