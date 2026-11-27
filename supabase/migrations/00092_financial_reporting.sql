-- ============================================================================
-- 00092 — Financial reporting: cost at sale time + P&L, trend and product
--          profitability aggregates
-- ─────────────────────────────────────────────────────────────────────────────
-- WHY
--   The old financial report summed orders in the browser (capped at 1,000
--   rows, broke past a few hundred orders), counted tax as revenue, ignored
--   partial refunds, and costed every past sale at TODAY's cost price — so
--   editing a cost rewrote history, and a product with no cost counted as
--   pure profit. These functions compute in the database from recorded data
--   only, and report what they could NOT compute instead of guessing.
--
-- DEFINITIONS (all money ex-tax unless stated)
--   Gross sales       Σ quantity × unit_price on lines of orders placed in the
--                     period (completed or later refunded — a refund is booked
--                     separately, on its own date).
--   Discounts         line discounts (incl. negotiated prices) + order-level
--                     discounts (loyalty redemption): orders.discount_amount −
--                     Σ line discounts.
--   Refunds           refund payments (payments.status = 'refunded') made in
--                     the period, by refund date.
--   Net sales         gross sales − discounts − refunds.
--   COGS              base units sold × cost per base unit, where cost is the
--                     cost RECORDED ON THE LINE at sale time (order_items.
--                     unit_cost, new here) or, for older lines, the product's
--                     current cost (flagged "estimated"). Lines with neither
--                     are "missing cost" and are excluded from COGS and from
--                     every profit figure that claims to be known. Returned
--                     stock (stock_adjustments reason 'return') is credited
--                     back at cost.
--   Inventory losses  damage, theft and stock-take shortfalls
--                     (count_correction < 0) in the period, valued at cost.
--   Expenses          APPROVED expenses dated in the period. Pending ones are
--                     reported separately, never included.
--   Tax collected     informational only; it is owed, not earned.
--
-- SECURITY INVOKER: RLS applies through the caller. get_tenant_id() scopes to
-- the caller's organisation. p_branch_id NULL = all branches.
-- Ranges are half-open: [p_from, p_to).
-- ============================================================================

-- ─── Cost at sale time ──────────────────────────────────────────────────────

alter table public.order_items
  add column if not exists unit_cost numeric(12, 4);

comment on column public.order_items.unit_cost is
  'Cost of ONE BASE unit at the moment of sale (products.cost_price then). NULL for lines sold before this was recorded, or when the product had no cost.';

-- ─── Shared line view ───────────────────────────────────────────────────────
-- One row per sold line in the range, with its base quantity, resolved cost,
-- where that cost came from, and its share of any order-level discount.

create or replace function public.report_sale_lines(
  p_branch_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table (
  order_id uuid,
  order_created_at timestamptz,
  product_id uuid,
  product_name text,
  base_qty numeric,
  gross numeric,
  line_discount numeric,
  line_net numeric,
  order_discount_share numeric,
  tax numeric,
  unit_cost numeric,
  cost_source text
)
language sql
stable
security invoker
set search_path = public
as $$
  with o as (
    select id, created_at, discount_amount
    from public.orders
    where org_id = public.get_tenant_id()
      and (p_branch_id is null or branch_id = p_branch_id)
      and status in ('completed', 'refunded')
      and created_at >= p_from and created_at < p_to
  ),
  totals as (
    select oi.order_id,
           sum(oi.total_amount) as lines_net,
           sum(coalesce(oi.discount_amount, 0)) as lines_disc
    from public.order_items oi
    join o on o.id = oi.order_id
    group by oi.order_id
  )
  select
    o.id,
    o.created_at,
    oi.product_id,
    oi.product_name,
    coalesce(oi.base_quantity, oi.quantity * coalesce(oi.unit_factor, 1)),
    oi.quantity * oi.unit_price,
    coalesce(oi.discount_amount, 0),
    oi.total_amount,
    -- Order-level discount spread over the order's lines by their share.
    case when t.lines_net > 0
      then greatest(o.discount_amount - t.lines_disc, 0) * oi.total_amount / t.lines_net
      else 0 end,
    coalesce(oi.tax_amount, 0),
    case
      when oi.unit_cost > 0 then oi.unit_cost
      when pr.cost_price > 0 then pr.cost_price
      else null
    end,
    case
      when oi.unit_cost > 0 then 'recorded'
      when pr.cost_price > 0 then 'estimated'
      else 'missing'
    end
  from public.order_items oi
  join o on o.id = oi.order_id
  join totals t on t.order_id = o.id
  left join public.products pr on pr.id = oi.product_id;
$$;

-- ─── Does a refund return still have its order? ─────────────────────────────

create or replace function public.report_return_has_order(p_org_id uuid, p_notes text)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (
    select 1 from public.orders o
    where o.org_id = p_org_id
      and o.id::text like (substring(coalesce(p_notes, '') from 'Order ([0-9a-f]{8})') || '%')
  );
$$;

-- ─── P&L summary ────────────────────────────────────────────────────────────

create or replace function public.report_financial_summary(
  p_branch_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with l as (
    select * from public.report_sale_lines(p_branch_id, p_from, p_to)
  ),
  sales as (
    select
      count(distinct order_id)                                         as orders,
      coalesce(sum(base_qty), 0)                                       as units,
      coalesce(sum(gross), 0)                                          as gross_sales,
      coalesce(sum(line_discount), 0)                                  as line_discounts,
      coalesce(sum(order_discount_share), 0)                           as order_discounts,
      coalesce(sum(tax), 0)                                            as tax_on_lines,
      coalesce(sum(base_qty * unit_cost) filter (where unit_cost is not null), 0) as cogs_sold,
      coalesce(sum(line_net - order_discount_share) filter (where cost_source = 'recorded'), 0)  as rev_recorded,
      coalesce(sum(line_net - order_discount_share) filter (where cost_source = 'estimated'), 0) as rev_estimated,
      coalesce(sum(line_net - order_discount_share) filter (where cost_source = 'missing'), 0)   as rev_missing,
      count(distinct product_id) filter (where cost_source = 'missing')                         as products_missing_cost_sold
    from l
  ),
  tax as (
    select coalesce(sum(tax_amount), 0) as tax_collected
    from public.orders
    where org_id = public.get_tenant_id()
      and (p_branch_id is null or branch_id = p_branch_id)
      and status in ('completed', 'refunded')
      and created_at >= p_from and created_at < p_to
  ),
  refunds as (
    select coalesce(sum(abs(p.amount)), 0) as amount, count(*) as count
    from public.payments p
    join public.orders o on o.id = p.order_id
    where o.org_id = public.get_tenant_id()
      and (p_branch_id is null or o.branch_id = p_branch_id)
      and p.status = 'refunded'
      and p.created_at >= p_from and p.created_at < p_to
  ),
  adj as (
    select
      sa.reason,
      sa.quantity_change as qty,
      nullif(pr.cost_price, 0) as cost,
      sa.notes
    from public.stock_adjustments sa
    left join public.products pr on pr.id = sa.product_id
    where sa.org_id = public.get_tenant_id()
      and (p_branch_id is null or sa.branch_id = p_branch_id)
      and sa.created_at >= p_from and sa.created_at < p_to
      and sa.reason in ('return', 'damage', 'theft', 'count_correction')
      -- A refund's stock return only counts while its order still exists
      -- (the refund flow notes "Refund - Order <first 8 of id>"). Returns
      -- left behind by deleted test orders would otherwise credit COGS for
      -- a sale that is no longer in the figures.
      and (sa.reason <> 'return' or public.report_return_has_order(sa.org_id, sa.notes))
  ),
  stock_moves as (
    select
      coalesce(sum(qty * cost) filter (where reason = 'return' and qty > 0), 0)                as returns_cost,
      coalesce(sum(-qty * cost) filter (where reason = 'damage' and qty < 0), 0)               as damage,
      coalesce(sum(-qty * cost) filter (where reason = 'theft' and qty < 0), 0)                as theft,
      coalesce(sum(-qty * cost) filter (where reason = 'count_correction' and qty < 0), 0)     as shrinkage,
      -- Reported for information only (never netted against losses in the
    -- app: a first stock-take is usually opening stock, not found stock).
    -- Positive corrections booked by a hand-entered sale that outran the
      -- books are bookkeeping, not found stock; leave them out.
      coalesce(sum(qty * cost) filter (where reason = 'count_correction' and qty > 0
                                         and coalesce(notes, '') not like 'Recorded stock was short%'), 0) as found,
      count(*) filter (where cost is null and reason in ('damage', 'theft', 'count_correction') and qty < 0) as losses_missing_cost
    from adj
  ),
  exp as (
    select
      coalesce(sum(e.amount) filter (where e.status = 'approved'
                 and (p_branch_id is null or e.branch_id = p_branch_id)), 0)          as approved,
      coalesce(sum(e.amount) filter (where e.status = 'approved'
                 and p_branch_id is not null and e.branch_id is null), 0)             as org_wide_excluded,
      count(*) filter (where e.status = 'pending'
                 and (p_branch_id is null or e.branch_id = p_branch_id))              as pending_count,
      coalesce(sum(e.amount) filter (where e.status = 'pending'
                 and (p_branch_id is null or e.branch_id = p_branch_id)), 0)          as pending_amount
    from public.expenses e
    where e.org_id = public.get_tenant_id()
      and e.expense_date >= p_from::date and e.expense_date < p_to::date
  ),
  exp_cat as (
    select coalesce(jsonb_agg(jsonb_build_object('category', name, 'amount', amount)
                              order by amount desc), '[]'::jsonb) as rows
    from (
      select coalesce(c.name, 'Uncategorised') as name, round(sum(e.amount), 2) as amount
      from public.expenses e
      left join public.expense_categories c on c.id = e.category_id
      where e.org_id = public.get_tenant_id()
        and e.status = 'approved'
        and (p_branch_id is null or e.branch_id = p_branch_id)
        and e.expense_date >= p_from::date and e.expense_date < p_to::date
      group by coalesce(c.name, 'Uncategorised')
    ) x
  ),
  catalogue as (
    select
      count(*) as active_products,
      count(*) filter (where coalesce(cost_price, 0) <= 0) as active_missing_cost
    from public.products
    where org_id = public.get_tenant_id()
      and (p_branch_id is null or branch_id = p_branch_id)
      and is_active
  )
  select jsonb_build_object(
    'orders',                 s.orders,
    'units',                  round(s.units, 2),
    'gross_sales',            round(s.gross_sales, 2),
    'line_discounts',         round(s.line_discounts, 2),
    'order_discounts',        round(s.order_discounts, 2),
    'refunds',                round(r.amount, 2),
    'refund_count',           r.count,
    'tax_collected',          round(t.tax_collected, 2),
    'cogs_sold',              round(s.cogs_sold, 2),
    'returns_cost',           round(m.returns_cost, 2),
    'revenue_cost_recorded',  round(s.rev_recorded, 2),
    'revenue_cost_estimated', round(s.rev_estimated, 2),
    'revenue_cost_missing',   round(s.rev_missing, 2),
    'products_missing_cost_sold', s.products_missing_cost_sold,
    'loss_damage',            round(m.damage, 2),
    'loss_theft',             round(m.theft, 2),
    'loss_shrinkage',         round(m.shrinkage, 2),
    'stock_found',            round(m.found, 2),
    'losses_missing_cost',    m.losses_missing_cost,
    'expenses',               round(e.approved, 2),
    'expenses_org_wide_excluded', round(e.org_wide_excluded, 2),
    'expenses_pending_count', e.pending_count,
    'expenses_pending_amount', round(e.pending_amount, 2),
    'expenses_by_category',   ec.rows,
    'active_products',        c.active_products,
    'active_products_missing_cost', c.active_missing_cost
  )
  from sales s, tax t, refunds r, stock_moves m, exp e, exp_cat ec, catalogue c;
$$;

-- ─── Trend ──────────────────────────────────────────────────────────────────

create or replace function public.report_financial_trend(
  p_branch_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_bucket text   -- 'day' | 'week' | 'month'
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with b as (
    select case when p_bucket in ('day', 'week', 'month') then p_bucket else 'day' end as unit
  ),
  sales as (
    select date_trunc((select unit from b), order_created_at) as bucket,
           sum(line_net - order_discount_share) as net_before_refunds,
           sum(base_qty * unit_cost) filter (where unit_cost is not null) as cogs,
           sum(line_net - order_discount_share) filter (where cost_source = 'missing') as rev_missing,
           sum(line_net - order_discount_share) filter (where cost_source <> 'missing') as costed
    from public.report_sale_lines(p_branch_id, p_from, p_to)
    group by 1
  ),
  refunds as (
    select date_trunc((select unit from b), p.created_at) as bucket, sum(abs(p.amount)) as refunds
    from public.payments p
    join public.orders o on o.id = p.order_id
    where o.org_id = public.get_tenant_id()
      and (p_branch_id is null or o.branch_id = p_branch_id)
      and p.status = 'refunded'
      and p.created_at >= p_from and p.created_at < p_to
    group by 1
  ),
  exp as (
    select date_trunc((select unit from b), e.expense_date::timestamptz) as bucket, sum(e.amount) as expenses
    from public.expenses e
    where e.org_id = public.get_tenant_id()
      and e.status = 'approved'
      and (p_branch_id is null or e.branch_id = p_branch_id)
      and e.expense_date >= p_from::date and e.expense_date < p_to::date
    group by 1
  ),
  buckets as (
    select generate_series(
      date_trunc((select unit from b), p_from),
      date_trunc((select unit from b), p_to - interval '1 microsecond'),
      ('1 ' || (select unit from b))::interval
    ) as bucket
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'bucket',      bk.bucket,
           'net_sales',   round(coalesce(s.net_before_refunds, 0) - coalesce(r.refunds, 0), 2),
           'cogs',        round(coalesce(s.cogs, 0), 2),
           -- Profit only on sales whose cost is known; refunds apportioned
           -- by that share. Never net sales minus partial costs.
           'costed_sales', round(coalesce(s.costed, 0)
                                 - coalesce(r.refunds, 0) * coalesce(s.costed / nullif(s.net_before_refunds, 0), 1), 2),
           'gross_profit', round(coalesce(s.costed, 0)
                                 - coalesce(r.refunds, 0) * coalesce(s.costed / nullif(s.net_before_refunds, 0), 1)
                                 - coalesce(s.cogs, 0), 2),
           'expenses',    round(coalesce(e.expenses, 0), 2),
           -- Unknowable while any sale in the bucket lacks a cost.
           'net_profit',  case when coalesce(s.rev_missing, 0) > 0 then null
                               else round(coalesce(s.costed, 0) - coalesce(r.refunds, 0)
                                          - coalesce(s.cogs, 0) - coalesce(e.expenses, 0), 2) end,
           'revenue_missing_cost', round(coalesce(s.rev_missing, 0), 2)
         ) order by bk.bucket), '[]'::jsonb)
  from buckets bk
  left join sales s on s.bucket = bk.bucket
  left join refunds r on r.bucket = bk.bucket
  left join exp e on e.bucket = bk.bucket;
$$;

-- ─── Product profitability ──────────────────────────────────────────────────

create or replace function public.report_product_profitability(
  p_branch_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with prod as (
    select p.id, p.name, p.sku, p.unit, p.base_price, p.cost_price,
           p.track_inventory, p.created_at, p.branch_id, c.name as category
    from public.products p
    left join public.categories c on c.id = p.category_id
    where p.org_id = public.get_tenant_id()
      and (p_branch_id is null or p.branch_id = p_branch_id)
      and p.is_active
  ),
  sales as (
    select product_id,
           sum(base_qty)                                         as units,
           sum(gross)                                            as gross,
           sum(line_discount + order_discount_share)             as discounts,
           sum(line_net - order_discount_share)                  as net,
           sum(base_qty * unit_cost) filter (where unit_cost is not null) as cogs,
           bool_or(cost_source = 'missing')                      as any_missing,
           bool_or(cost_source = 'estimated')                    as any_estimated,
           count(distinct order_id)                              as orders
    from public.report_sale_lines(p_branch_id, p_from, p_to)
    group by product_id
  ),
  returns as (
    select product_id, sum(quantity_change) as returned
    from public.stock_adjustments
    where org_id = public.get_tenant_id()
      and (p_branch_id is null or branch_id = p_branch_id)
      and reason = 'return' and quantity_change > 0
      and created_at >= p_from and created_at < p_to
      and public.report_return_has_order(org_id, notes)
    group by product_id
  ),
  stock as (
    select product_id, sum(quantity) as qty
    from public.inventory
    where org_id = public.get_tenant_id()
      and (p_branch_id is null or branch_id = p_branch_id)
    group by product_id
  ),
  last_sale as (
    select oi.product_id, max(o.created_at) as last_sold_at
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.org_id = public.get_tenant_id()
      and (p_branch_id is null or o.branch_id = p_branch_id)
      and o.status in ('completed', 'refunded')
    group by oi.product_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id',    p.id,
    'name',          p.name,
    'sku',           p.sku,
    'category',      p.category,
    'unit',          p.unit,
    'price',         p.base_price,
    'cost',          nullif(p.cost_price, 0),
    'track_inventory', p.track_inventory,
    'created_at',    p.created_at,
    'units_sold',    round(coalesce(s.units, 0), 2),
    'orders',        coalesce(s.orders, 0),
    'gross_sales',   round(coalesce(s.gross, 0), 2),
    'discounts',     round(coalesce(s.discounts, 0), 2),
    'net_sales',     round(coalesce(s.net, 0), 2),
    'cogs',          case when s.product_id is null or s.any_missing then null else round(coalesce(s.cogs, 0), 2) end,
    'cost_status',   case when s.any_missing or coalesce(p.cost_price, 0) <= 0 and s.product_id is null then 'missing'
                          when s.any_estimated then 'estimated' else 'recorded' end,
    'returned_units', round(coalesce(rt.returned, 0), 2),
    'stock',         round(coalesce(st.qty, 0), 2),
    'stock_value_cost',   case when coalesce(p.cost_price, 0) > 0 then round(greatest(coalesce(st.qty, 0), 0) * p.cost_price, 2) end,
    'stock_value_retail', round(greatest(coalesce(st.qty, 0), 0) * coalesce(p.base_price, 0), 2),
    'last_sold_at',  ls.last_sold_at
  )), '[]'::jsonb)
  from prod p
  left join sales s on s.product_id = p.id
  left join returns rt on rt.product_id = p.id
  left join stock st on st.product_id = p.id
  left join last_sale ls on ls.product_id = p.id;
$$;

grant execute on function public.report_return_has_order(uuid, text) to authenticated;
grant execute on function public.report_sale_lines(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.report_financial_summary(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.report_financial_trend(uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function public.report_product_profitability(uuid, timestamptz, timestamptz) to authenticated;
