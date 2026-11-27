-- ─────────────────────────────────────────────────────────────────────────────
-- 00087 — Cashiers cannot refund, enforced in the database
--
-- The app refuses refunds for the cashier role (lib/auth/guard.ts
-- assertCanRefund), but a till runs under the session of the manager who
-- unlocked it, so anything that skips the server action — a direct table
-- write from the browser with that session — would refund as the manager.
-- These triggers apply the same rule at the table, against the EFFECTIVE
-- user: the PIN cashier punched in on the device (pos_device_sessions), or
-- the session user when nobody is.
--
-- A refund is any of:
--   * a payments row entering status 'refunded'
--   * an order moving to status 'refunded'
--   * a cash_movements row of type 'refund' (manual cash refund at the till)
--
-- Service-role writes (webhooks, platform-admin RPCs) have no auth.uid()
-- and are not affected.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.refund_actor_is_cashier()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.role = 'cashier'
    from public.profiles p
    where p.id = coalesce(
      (select s.active_cashier_id
         from public.pos_device_sessions s
        where s.user_id = auth.uid()),
      auth.uid()
    )
  ), false);
$$;

revoke all on function public.refund_actor_is_cashier() from public;
grant execute on function public.refund_actor_is_cashier() to authenticated;

create or replace function public.tg_block_cashier_refunds()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_refund boolean := false;
begin
  if tg_table_name = 'payments' then
    v_is_refund := new.status = 'refunded'
      and (tg_op = 'INSERT' or old.status is distinct from 'refunded');
  elsif tg_table_name = 'orders' then
    v_is_refund := new.status = 'refunded'
      and old.status is distinct from 'refunded';
  elsif tg_table_name = 'cash_movements' then
    v_is_refund := new.type = 'refund'
      and (tg_op = 'INSERT' or old.type is distinct from 'refund');
  end if;

  if v_is_refund and public.refund_actor_is_cashier() then
    raise exception using
      errcode = '42501',
      message = 'Cashiers can''t process refunds. Ask a manager to sign in at the till.';
  end if;

  return new;
end;
$$;

drop trigger if exists block_cashier_refunds on public.payments;
create trigger block_cashier_refunds
  before insert or update of status on public.payments
  for each row execute function public.tg_block_cashier_refunds();

drop trigger if exists block_cashier_refunds on public.orders;
create trigger block_cashier_refunds
  before update of status on public.orders
  for each row execute function public.tg_block_cashier_refunds();

drop trigger if exists block_cashier_refunds on public.cash_movements;
create trigger block_cashier_refunds
  before insert or update of type on public.cash_movements
  for each row execute function public.tg_block_cashier_refunds();
