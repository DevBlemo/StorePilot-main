-- ============================================================================
-- STOREPILOT — Customer merge RPC (Phase D)
-- ─────────────────────────────────────────────────────────────────────────────
-- Same person at two branches — or the same customer entered twice with a
-- typo'd phone — leaves duplicate rows in public.customers. The merge RPC
-- collapses them: the loser's orders are reassigned to the winner, totals
-- (loyalty points, outstanding balance, last purchase) are summed/maxed,
-- and the loser is deleted.
--
-- Atomicity: a single function call wraps everything in one transaction.
-- If any step fails the merge rolls back and both customers stay intact.
--
-- Audit trail (from 00018) captures the moves automatically:
--   * one 'update · orders' row per moved order
--   * one 'update · customers' row for the winner (aggregated fields)
--   * one 'delete · customers' row for the loser
-- ============================================================================

CREATE OR REPLACE FUNCTION public.merge_customers(
  p_winner_id uuid,
  p_loser_id  uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id     uuid;
  v_caller_role   text;
  v_caller_org    uuid;
  v_winner        public.customers%ROWTYPE;
  v_loser         public.customers%ROWTYPE;
  v_orders_moved  int;
  v_merged_notes  text;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_winner_id = p_loser_id THEN
    RAISE EXCEPTION 'Cannot merge a customer with themselves';
  END IF;

  SELECT org_id, role INTO v_caller_org, v_caller_role
  FROM public.profiles
  WHERE id = v_caller_id;

  IF lower(coalesce(v_caller_role, '')) NOT IN ('owner', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only administrators can merge customers';
  END IF;

  SELECT * INTO v_winner FROM public.customers WHERE id = p_winner_id;
  SELECT * INTO v_loser  FROM public.customers WHERE id = p_loser_id;

  IF v_winner.id IS NULL THEN RAISE EXCEPTION 'Winner customer not found'; END IF;
  IF v_loser.id  IS NULL THEN RAISE EXCEPTION 'Loser customer not found';  END IF;

  IF v_winner.org_id <> v_caller_org OR v_loser.org_id <> v_caller_org THEN
    RAISE EXCEPTION 'Both customers must be in your organisation';
  END IF;

  -- Step 1: reassign every order. Doing this BEFORE the delete avoids
  -- ON DELETE SET NULL clobbering customer_id.
  UPDATE public.orders
  SET customer_id = p_winner_id
  WHERE customer_id = p_loser_id;
  GET DIAGNOSTICS v_orders_moved = ROW_COUNT;

  -- Step 2: aggregate the loser's running totals onto the winner. Notes
  -- and tags are unioned so the merge doesn't silently throw data away.
  v_merged_notes := nullif(
    btrim(
      concat_ws(
        E'\n\n',
        nullif(v_winner.notes, ''),
        CASE
          WHEN nullif(v_loser.notes, '') IS NULL THEN NULL
          ELSE E'--- merged from "' || v_loser.name || '" ---' || E'\n' || v_loser.notes
        END
      )
    ),
    ''
  );

  UPDATE public.customers
  SET
    loyalty_points       = v_winner.loyalty_points + v_loser.loyalty_points,
    outstanding_balance  = v_winner.outstanding_balance + v_loser.outstanding_balance,
    last_purchase_at     = GREATEST(v_winner.last_purchase_at, v_loser.last_purchase_at),
    tags                 = (
      SELECT coalesce(array_agg(DISTINCT t), ARRAY[]::text[])
      FROM unnest(v_winner.tags || v_loser.tags) AS t
      WHERE t IS NOT NULL AND t <> ''
    ),
    notes                = v_merged_notes,
    updated_at           = now()
  WHERE id = p_winner_id;

  -- Step 3: delete the loser. The cascade on orders.customer_id is moot
  -- now since we've already moved them; nothing else references customers.
  DELETE FROM public.customers WHERE id = p_loser_id;

  RETURN jsonb_build_object(
    'ok',                     true,
    'orders_moved',           v_orders_moved,
    'merged_loyalty_points',  v_loser.loyalty_points,
    'merged_outstanding',     v_loser.outstanding_balance,
    'merged_loser_name',      v_loser.name
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.merge_customers(uuid, uuid) TO authenticated;

COMMENT ON FUNCTION public.merge_customers(uuid, uuid) IS
  'Merge two customer records: reassign loser''s orders to winner, sum loyalty points + outstanding balance, max last_purchase_at, union tags, append notes, then delete the loser. Org-admin only.';
