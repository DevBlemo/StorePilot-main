-- ============================================================================
-- 00093 — Activity trail
--
-- A record of who did what, when, and what changed, in every organisation,
-- that support can rely on when a customer says "my products disappeared".
--
-- 1. The trail can't be erased. admin_wipe_org_data's "history" group used to
--    DELETE the org's audit_logs, so a wipe destroyed the record of everything
--    before it (this is exactly what hid the cause of a customer's missing
--    products). History now means AI conversations only, and audit_logs is
--    append-only: rows can't be edited or deleted, except the two things the
--    database itself must do — null a user or branch that was deleted, and
--    remove the rows of an organisation that is deleted outright.
--
-- 2. platform_activity_feed — every organisation's activity for the admin
--    console, grouped into bursts ("Deleted 152 products") and flagged when
--    risky. Metadata only: who, what kind of record, how many, when. No
--    record contents, so it needs no support session.
--
-- 3. org_activity_feed — one organisation's activity in full: record names
--    and field-by-field changes. Contents of a customer's records, so it
--    requires an open support session for that org, the same rule as every
--    other tenant-data viewer.
--
-- Both read only; SECURITY DEFINER with explicit checks, because the
-- grouping has to see rows across actors that RLS would otherwise filter.
-- ============================================================================

-- ─── 1. Wipe no longer deletes the trail ────────────────────────────────────

CREATE OR REPLACE FUNCTION public.org_data_group_tables(p_group text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_group
    -- Deleting orders cascades order_items and payments; cash_movements,
    -- invoices and loyalty_ledger keep their rows with the link set null.
    WHEN 'sales' THEN ARRAY['orders', 'order_items', 'payments']

    -- products cascades widely. quota_usage rides along because it counts
    -- lifetime products against the plan — leaving it would have a shop that
    -- deleted its catalogue still at its product ceiling.
    WHEN 'catalogue' THEN ARRAY[
      'products', 'product_units', 'product_variants', 'categories',
      'promotions', 'quota_usage'
    ]

    WHEN 'stock' THEN ARRAY[
      'inventory', 'inventory_batches', 'stock_adjustments',
      'stock_takes', 'stock_take_items',
      'transfer_orders', 'transfer_order_items',
      'purchase_orders', 'purchase_order_items',
      'production_recipes', 'production_recipe_items', 'production_batches',
      'stock_alert_events', 'stock_alert_states',
      'stock_notifications', 'stock_notification_recipients'
    ]

    WHEN 'customers' THEN ARRAY['customers', 'loyalty_ledger']
    WHEN 'suppliers' THEN ARRAY['suppliers']

    WHEN 'finance' THEN ARRAY[
      'invoices', 'invoice_items', 'invoice_payments',
      'expenses', 'recurring_expenses', 'expense_budgets', 'expense_categories'
    ]

    -- What staff did at the till, as opposed to who they are. The logins
    -- themselves are in profiles and are never touched.
    WHEN 'staff_activity' THEN ARRAY[
      'shifts', 'cash_movements', 'time_clock_entries'
    ]

    -- audit_logs is deliberately absent: the activity trail is never wiped.
    WHEN 'history' THEN ARRAY[
      'ai_conversations', 'ai_messages',
      'ai_usage_log', 'ai_response_cache'
    ]
    ELSE ARRAY[]::text[]
  END;
$$;

CREATE OR REPLACE FUNCTION public.admin_wipe_org_data(
  p_org_id       uuid,
  p_groups       text[],
  /** The org's exact name, typed back. Guards against wiping the wrong row. */
  p_confirm_name text,
  p_reason       text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org      public.organisations;
  v_expanded text[];
  v_preview  jsonb;
BEGIN
  -- Destroying a tenant's records is an admin-tier action, not support-tier.
  -- Reading their data to help them is one thing; erasing it is another.
  IF NOT public.platform_admin_at_least('admin') THEN
    RAISE EXCEPTION 'admin_wipe_org_data: requires admin tier or higher'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'admin_wipe_org_data: a reason of at least 10 characters is required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_org FROM public.organisations WHERE id = p_org_id FOR UPDATE;
  IF v_org.id IS NULL THEN
    RAISE EXCEPTION 'admin_wipe_org_data: organisation % not found', p_org_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.has_active_support_session(p_org_id) THEN
    RAISE EXCEPTION 'admin_wipe_org_data: requires an active support session for org %', p_org_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Typed confirmation. Case- and space-insensitive, because the point is to
  -- prove the operator knows which tenant they are on, not to test typing.
  IF lower(trim(COALESCE(p_confirm_name, ''))) <> lower(trim(v_org.name)) THEN
    RAISE EXCEPTION 'admin_wipe_org_data: confirmation name does not match "%"', v_org.name
      USING ERRCODE = 'check_violation';
  END IF;

  v_expanded := public.expand_org_data_groups(p_groups);
  IF array_length(v_expanded, 1) IS NULL THEN
    RAISE EXCEPTION 'admin_wipe_org_data: no data groups selected'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Counted and recorded BEFORE anything goes, so the audit row survives the
  -- deletion it describes. A count taken afterwards would all be zero.
  v_preview := public.admin_org_data_preview(p_org_id, p_groups);

  PERFORM public.record_platform_audit(
    'organisation', p_org_id::text, 'wipe_data',
    p_org_id, NULL,
    v_preview, NULL, p_reason,
    jsonb_build_object(
      'requested_groups', to_jsonb(p_groups),
      'effective_groups', to_jsonb(v_expanded)
    )
  );

  /* Deletion order.
     Parents last, and the NO ACTION references to branches mean nothing here
     because branches are never deleted. Within a group the cascades do most
     of the work; the explicit statements below exist so the order is legible
     rather than depending on which FK happens to fire first. */

  IF 'history' = ANY(v_expanded) THEN
    DELETE FROM public.ai_messages      WHERE org_id = p_org_id;
    DELETE FROM public.ai_conversations WHERE org_id = p_org_id;
    DELETE FROM public.ai_usage_log     WHERE org_id = p_org_id;
    DELETE FROM public.ai_response_cache WHERE org_id = p_org_id;
    -- audit_logs is not deleted: see 00093. The wipe itself is logged there.
  END IF;

  IF 'finance' = ANY(v_expanded) THEN
    -- invoice_items and invoice_payments cascade from invoices.
    DELETE FROM public.invoices           WHERE org_id = p_org_id;
    DELETE FROM public.expenses           WHERE org_id = p_org_id;
    DELETE FROM public.recurring_expenses WHERE org_id = p_org_id;
    DELETE FROM public.expense_budgets    WHERE org_id = p_org_id;
    DELETE FROM public.expense_categories WHERE org_id = p_org_id;
  END IF;

  IF 'staff_activity' = ANY(v_expanded) THEN
    DELETE FROM public.cash_movements     WHERE org_id = p_org_id;
    DELETE FROM public.shifts             WHERE org_id = p_org_id;
    DELETE FROM public.time_clock_entries WHERE org_id = p_org_id;
  END IF;

  IF 'sales' = ANY(v_expanded) THEN
    -- order_items and payments cascade from orders.
    DELETE FROM public.orders WHERE org_id = p_org_id;
  END IF;

  IF 'customers' = ANY(v_expanded) THEN
    -- loyalty_ledger cascades; orders/invoices keep their rows with the
    -- customer link set null, which is what a walk-in sale looks like.
    DELETE FROM public.customers WHERE org_id = p_org_id;
  END IF;

  IF 'stock' = ANY(v_expanded) THEN
    DELETE FROM public.stock_alert_events           WHERE org_id = p_org_id;
    DELETE FROM public.stock_alert_states           WHERE org_id = p_org_id;
    DELETE FROM public.stock_notifications          WHERE org_id = p_org_id;
    DELETE FROM public.stock_notification_recipients WHERE org_id = p_org_id;
    DELETE FROM public.production_batches           WHERE org_id = p_org_id;
    DELETE FROM public.production_recipes           WHERE org_id = p_org_id;
    DELETE FROM public.transfer_orders              WHERE org_id = p_org_id;
    DELETE FROM public.purchase_orders              WHERE org_id = p_org_id;
    DELETE FROM public.stock_takes                  WHERE org_id = p_org_id;
    DELETE FROM public.stock_adjustments            WHERE org_id = p_org_id;
    DELETE FROM public.inventory_batches            WHERE org_id = p_org_id;
    DELETE FROM public.inventory                    WHERE org_id = p_org_id;
  END IF;

  IF 'suppliers' = ANY(v_expanded) THEN
    DELETE FROM public.suppliers WHERE org_id = p_org_id;
  END IF;

  IF 'catalogue' = ANY(v_expanded) THEN
    DELETE FROM public.promotions       WHERE org_id = p_org_id;
    DELETE FROM public.product_units    WHERE org_id = p_org_id;
    DELETE FROM public.product_variants WHERE org_id = p_org_id;
    DELETE FROM public.products         WHERE org_id = p_org_id;
    DELETE FROM public.categories       WHERE org_id = p_org_id;
    -- Lifetime plan counters. Left alone, a shop that cleared its catalogue
    -- would still be sitting at its product ceiling.
    DELETE FROM public.quota_usage      WHERE org_id = p_org_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'org_id', p_org_id,
    'org_name', v_org.name,
    'effective_groups', to_jsonb(v_expanded),
    'removed', v_preview -> 'counts',
    'total_rows', v_preview -> 'total_rows'
  );
END;
$$;

-- ─── Append-only trail ──────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.tg_audit_logs_append_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Only as part of deleting the organisation itself (FK cascade).
    IF NOT EXISTS (SELECT 1 FROM public.organisations WHERE id = OLD.org_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'audit_logs is append-only: activity records cannot be deleted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- UPDATE: only a deleted user or branch being nulled out (FK SET NULL),
  -- or a branch filled in where none was recorded. Nothing else may change.
  IF (to_jsonb(NEW) - 'user_id' - 'branch_id') = (to_jsonb(OLD) - 'user_id' - 'branch_id')
     AND (NEW.user_id IS NOT DISTINCT FROM OLD.user_id OR NEW.user_id IS NULL)
     AND (NEW.branch_id IS NOT DISTINCT FROM OLD.branch_id OR NEW.branch_id IS NULL OR OLD.branch_id IS NULL)
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'audit_logs is append-only: activity records cannot be edited'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER IF EXISTS audit_logs_append_only ON public.audit_logs;
CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_logs_append_only();

-- Cross-organisation reads scan by time, not by org.
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_all
  ON public.audit_logs (created_at DESC);

-- ─── Shared helpers ─────────────────────────────────────────────────────────

/** A human name for a logged row: product name, customer name, order number… */
CREATE OR REPLACE FUNCTION public.audit_entity_label(p_entity_type text, p_row jsonb)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_product uuid;
  v_label   text;
BEGIN
  IF p_row IS NULL THEN RETURN NULL; END IF;

  -- Stock rows are about a product: name the product, even a deleted one
  -- (its last snapshot is in the trail).
  IF p_entity_type IN ('inventory', 'stock_adjustments', 'inventory_batches', 'product_variants', 'order_items')
     AND p_row ? 'product_id' THEN
    v_product := nullif(p_row->>'product_id', '')::uuid;
    SELECT name INTO v_label FROM public.products WHERE id = v_product;
    IF v_label IS NULL THEN
      SELECT coalesce(old_values, new_values)->>'name' INTO v_label
      FROM public.audit_logs
      WHERE entity_type = 'products' AND entity_id = v_product
      ORDER BY created_at DESC LIMIT 1;
    END IF;
    IF v_label IS NOT NULL THEN
      RETURN v_label || coalesce(' (' || nullif(p_row->>'name', '') || ')', '');
    END IF;
  END IF;

  RETURN coalesce(
    nullif(p_row->>'name', ''),
    nullif(p_row->>'title', ''),
    nullif(trim(coalesce(p_row->>'first_name', '') || ' ' || coalesce(p_row->>'last_name', '')), ''),
    nullif(p_row->>'invoice_number', ''),
    nullif(p_row->>'order_number', ''),
    nullif(p_row->>'receipt_number', ''),
    nullif(p_row->>'description', ''),
    nullif(p_row->>'reference', ''),
    nullif(p_row->>'email', '')
  );
END;
$$;

/** Fields that differ between two snapshots, as {field: [before, after]}. */
CREATE OR REPLACE FUNCTION public.audit_changes(p_old jsonb, p_new jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT coalesce(jsonb_object_agg(k, jsonb_build_array(p_old->k, p_new->k)), '{}'::jsonb)
  FROM (
    SELECT k FROM jsonb_object_keys(coalesce(p_new, '{}'::jsonb)) k
    UNION
    SELECT k FROM jsonb_object_keys(coalesce(p_old, '{}'::jsonb)) k
  ) keys
  WHERE (p_old->k) IS DISTINCT FROM (p_new->k)
    AND k NOT IN ('updated_at', 'search_vector', 'fts');
$$;

/** Who someone is, for the trail: platform admin, staff member, or system. */
CREATE OR REPLACE FUNCTION public.audit_actor(p_user_id uuid)
RETURNS TABLE (kind text, name text, email text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    CASE
      WHEN p_user_id IS NULL THEN 'system'
      WHEN pa.user_id IS NOT NULL THEN 'platform_admin'
      ELSE 'staff'
    END,
    CASE
      WHEN p_user_id IS NULL THEN 'System'
      ELSE coalesce(
        nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
        pa.email, p.email, u.email, 'Deleted user'
      )
    END,
    coalesce(pa.email, p.email, u.email)
  FROM (SELECT p_user_id AS id) x
  LEFT JOIN public.platform_admins pa ON pa.user_id = x.id
  LEFT JOIN public.profiles p        ON p.id = x.id
  LEFT JOIN auth.users u             ON u.id = x.id;
$$;

REVOKE ALL ON FUNCTION public.audit_entity_label(text, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.audit_actor(uuid) FROM public, anon;

-- ─── 2. Every organisation, metadata only ───────────────────────────────────

CREATE OR REPLACE FUNCTION public.platform_activity_feed(
  p_since     timestamptz,
  p_until     timestamptz DEFAULT now(),
  p_org_id    uuid DEFAULT NULL,
  p_flagged   boolean DEFAULT false,
  p_actor     text DEFAULT NULL,   -- 'staff' | 'platform_admin' | NULL
  p_limit     integer DEFAULT 200
)
RETURNS TABLE (
  source          text,         -- 'tenant' | 'platform'
  org_id          uuid,
  org_name        text,
  subscription_id uuid,
  actor_id        uuid,
  actor_kind      text,
  actor_name      text,
  actor_email     text,
  action          text,
  entity_type     text,
  row_count       bigint,
  started_at      timestamptz,
  ended_at        timestamptz,
  flagged         boolean,
  reason          text,
  detail          jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'platform_activity_feed: platform admins only'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_until - p_since > interval '92 days' THEN
    p_since := p_until - interval '92 days';
  END IF;

  RETURN QUERY
  WITH rows AS (
    SELECT a.org_id, a.user_id, a.action, a.entity_type, a.created_at,
      -- A new burst starts after a 2-minute gap in the same person's
      -- same kind of change, so an import or a wipe reads as one event.
      CASE WHEN a.created_at - lag(a.created_at) OVER w > interval '2 minutes'
                OR lag(a.created_at) OVER w IS NULL THEN 1 ELSE 0 END AS brk
    FROM public.audit_logs a
    WHERE a.created_at >= p_since AND a.created_at < p_until
      AND (p_org_id IS NULL OR a.org_id = p_org_id)
    WINDOW w AS (PARTITION BY a.org_id, a.user_id, a.action, a.entity_type ORDER BY a.created_at)
  ),
  bursts AS (
    SELECT r.*, sum(r.brk) OVER (
      PARTITION BY r.org_id, r.user_id, r.action, r.entity_type
      ORDER BY r.created_at ROWS UNBOUNDED PRECEDING) AS gid
    FROM rows r
  ),
  tenant AS (
    SELECT 'tenant'::text AS source, b.org_id, b.user_id AS actor_id,
      b.action, b.entity_type, count(*) AS row_count,
      min(b.created_at) AS started_at, max(b.created_at) AS ended_at,
      (b.action = 'delete' AND count(*) >= 20) AS flagged,
      NULL::text AS reason, NULL::jsonb AS detail
    FROM bursts b
    GROUP BY b.org_id, b.user_id, b.action, b.entity_type, b.gid
  ),
  platform AS (
    SELECT 'platform'::text, pa.org_id, pa.actor_id, pa.action, pa.entity_type,
      1::bigint, pa.occurred_at, pa.occurred_at,
      (pa.action IN ('wipe_data', 'delete', 'delete_org', 'hard_delete')),
      pa.reason,
      -- Group names and row counts only, never record contents.
      jsonb_strip_nulls(jsonb_build_object(
        'groups', pa.metadata->'effective_groups',
        'total_rows', pa.before->'total_rows'
      ))
    FROM public.platform_audit pa
    WHERE pa.occurred_at >= p_since AND pa.occurred_at < p_until
      AND pa.org_id IS NOT NULL
      AND (p_org_id IS NULL OR pa.org_id = p_org_id)
  ),
  merged AS (
    SELECT * FROM tenant UNION ALL SELECT * FROM platform
  )
  SELECT m.source, m.org_id, o.name,
    (SELECT s.id FROM public.subscriptions s WHERE s.org_id = m.org_id
      ORDER BY s.created_at DESC LIMIT 1),
    m.actor_id, act.kind, act.name, act.email,
    m.action, m.entity_type, m.row_count, m.started_at, m.ended_at,
    m.flagged, m.reason, m.detail
  FROM merged m
  JOIN public.organisations o ON o.id = m.org_id
  CROSS JOIN LATERAL public.audit_actor(m.actor_id) act
  WHERE (NOT p_flagged OR m.flagged)
    AND (p_actor IS NULL OR act.kind = p_actor)
  ORDER BY m.ended_at DESC
  LIMIT least(greatest(p_limit, 1), 500);
END;
$$;

REVOKE ALL ON FUNCTION public.platform_activity_feed(timestamptz, timestamptz, uuid, boolean, text, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.platform_activity_feed(timestamptz, timestamptz, uuid, boolean, text, integer) TO authenticated;

-- ─── 3. One organisation, in full (support session required) ───────────────

CREATE OR REPLACE FUNCTION public.org_activity_feed(
  p_org_id      uuid,
  p_since       timestamptz,
  p_until       timestamptz DEFAULT now(),
  p_action      text DEFAULT NULL,   -- 'create' | 'update' | 'delete'
  p_entity_type text DEFAULT NULL,
  p_actor_id    uuid DEFAULT NULL,
  p_search      text DEFAULT NULL,
  p_limit       integer DEFAULT 100
)
RETURNS TABLE (
  source       text,
  actor_id     uuid,
  actor_kind   text,
  actor_name   text,
  actor_email  text,
  action       text,
  entity_type  text,
  row_count    bigint,
  started_at   timestamptz,
  ended_at     timestamptz,
  flagged      boolean,
  reason       text,
  detail       jsonb,
  -- Up to 50 records in the burst: id, name, and for edits the fields that
  -- changed. For a single created or deleted record, its full snapshot.
  items        jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_search text := nullif(trim(coalesce(p_search, '')), '');
BEGIN
  IF NOT (public.is_platform_admin() AND public.has_active_support_session(p_org_id)) THEN
    RAISE EXCEPTION 'org_activity_feed: requires an active support session for this organisation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_until - p_since > interval '366 days' THEN
    p_since := p_until - interval '366 days';
  END IF;

  RETURN QUERY
  WITH rows AS (
    SELECT a.*,
      CASE WHEN a.created_at - lag(a.created_at) OVER w > interval '2 minutes'
                OR lag(a.created_at) OVER w IS NULL THEN 1 ELSE 0 END AS brk
    FROM public.audit_logs a
    WHERE a.org_id = p_org_id
      AND a.created_at >= p_since AND a.created_at < p_until
      AND (p_action IS NULL OR a.action = p_action)
      AND (p_entity_type IS NULL OR a.entity_type = p_entity_type)
      AND (p_actor_id IS NULL OR a.user_id = p_actor_id)
      AND (v_search IS NULL
           OR coalesce(a.new_values, a.old_values)::text ILIKE '%' || v_search || '%'
           OR a.entity_id::text = v_search)
    WINDOW w AS (PARTITION BY a.user_id, a.action, a.entity_type ORDER BY a.created_at)
  ),
  bursts AS (
    SELECT r.*, sum(r.brk) OVER (
      PARTITION BY r.user_id, r.action, r.entity_type
      ORDER BY r.created_at ROWS UNBOUNDED PRECEDING) AS gid
    FROM rows r
  ),
  numbered AS (
    SELECT b.*, row_number() OVER (
      PARTITION BY b.user_id, b.action, b.entity_type, b.gid ORDER BY b.created_at) AS n,
      count(*) OVER (PARTITION BY b.user_id, b.action, b.entity_type, b.gid) AS size
    FROM bursts b
  ),
  tenant AS (
    SELECT 'tenant'::text AS source, nb.user_id AS actor_id, nb.action, nb.entity_type,
      count(*) AS row_count, min(nb.created_at) AS started_at, max(nb.created_at) AS ended_at,
      (nb.action = 'delete' AND count(*) >= 20) AS flagged,
      NULL::text AS reason, NULL::jsonb AS detail,
      jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', nb.entity_id,
        'at', nb.created_at,
        'label', public.audit_entity_label(nb.entity_type, coalesce(nb.new_values, nb.old_values)),
        'changes', CASE WHEN nb.action = 'update'
                        THEN public.audit_changes(nb.old_values, nb.new_values) END,
        'snapshot', CASE WHEN nb.action <> 'update' AND nb.size = 1
                         THEN coalesce(nb.new_values, nb.old_values) END
      )) ORDER BY nb.created_at) FILTER (WHERE nb.n <= 50) AS items
    FROM numbered nb
    GROUP BY nb.user_id, nb.action, nb.entity_type, nb.gid
  ),
  platform AS (
    SELECT 'platform'::text, pa.actor_id, pa.action, pa.entity_type,
      1::bigint, pa.occurred_at, pa.occurred_at,
      (pa.action IN ('wipe_data', 'delete', 'delete_org', 'hard_delete')),
      pa.reason,
      jsonb_strip_nulls(jsonb_build_object(
        'groups', pa.metadata->'effective_groups',
        'counts', pa.before->'counts',
        'total_rows', pa.before->'total_rows',
        'metadata', pa.metadata
      )),
      NULL::jsonb
    FROM public.platform_audit pa
    WHERE pa.org_id = p_org_id
      AND pa.occurred_at >= p_since AND pa.occurred_at < p_until
      AND p_action IS NULL AND p_entity_type IS NULL AND v_search IS NULL
      AND (p_actor_id IS NULL OR pa.actor_id = p_actor_id)
  ),
  merged AS (
    SELECT * FROM tenant UNION ALL SELECT * FROM platform
  )
  SELECT m.source, m.actor_id, act.kind, act.name, act.email,
    m.action, m.entity_type, m.row_count, m.started_at, m.ended_at,
    m.flagged, m.reason, m.detail, m.items
  FROM merged m
  CROSS JOIN LATERAL public.audit_actor(m.actor_id) act
  ORDER BY m.ended_at DESC
  LIMIT least(greatest(p_limit, 1), 300);
END;
$$;

REVOKE ALL ON FUNCTION public.org_activity_feed(uuid, timestamptz, timestamptz, text, text, uuid, text, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.org_activity_feed(uuid, timestamptz, timestamptz, text, text, uuid, text, integer) TO authenticated;

/** The people who appear in one org's trail, for the "Person" filter. */
CREATE OR REPLACE FUNCTION public.org_activity_actors(p_org_id uuid)
RETURNS TABLE (actor_id uuid, actor_kind text, actor_name text, entries bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF NOT (public.is_platform_admin() AND public.has_active_support_session(p_org_id)) THEN
    RAISE EXCEPTION 'org_activity_actors: requires an active support session for this organisation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT x.user_id, act.kind, act.name, x.n
  FROM (SELECT a.user_id, count(*) AS n FROM public.audit_logs a
        WHERE a.org_id = p_org_id AND a.user_id IS NOT NULL GROUP BY a.user_id) x
  CROSS JOIN LATERAL public.audit_actor(x.user_id) act
  ORDER BY x.n DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.org_activity_actors(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.org_activity_actors(uuid) TO authenticated;
