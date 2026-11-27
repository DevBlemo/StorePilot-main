-- ─────────────────────────────────────────────────────────────────────────────
-- 00091 — A punched-in cashier can narrow a session's rights, never widen them
--
-- pos_device_sessions records which cashier is punched in on a device, and
-- its RLS lets each user write their own row with ANY active_cashier_id. The
-- design intent is a manager's tablet running as a cashier — fewer rights.
-- But a cashier signed in with their OWN account could write the owner's id
-- there and be judged as the owner wherever "the active cashier" decides:
--
--   * refund_actor_is_cashier() (00087) — the cashier could refund.
--   * tg_guard_price_permission() (00088) — the cashier could switch on
--     their own permission to change prices.
--
-- Both now judge BOTH people and take the stricter answer. (The app-side
-- guard, lib/auth/guard.ts, was fixed the same way: it intersects the two
-- permission sets.)
-- ─────────────────────────────────────────────────────────────────────────────

-- Cashier if EITHER the signed-in account or the punched-in cashier is one.
create or replace function public.refund_actor_is_cashier()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.role = 'cashier'
      and p.id in (
        auth.uid(),
        (select s.active_cashier_id
           from public.pos_device_sessions s
          where s.user_id = auth.uid())
      )
  );
$$;

-- Owner/admin required of the signed-in account AND of any punched-in
-- cashier, in the same organisation as the employee being changed.
create or replace function public.tg_guard_price_permission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_active uuid;
  v_ok boolean;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if not coalesce(new.can_apply_discounts, false) then
      return new;
    end if;
  elsif new.can_apply_discounts is not distinct from old.can_apply_discounts then
    return new;
  end if;

  select s.active_cashier_id into v_active
    from public.pos_device_sessions s
   where s.user_id = auth.uid();

  select bool_and(
           lower(p.role) in ('owner', 'admin', 'administrator', 'super_admin')
           and p.org_id = new.org_id
         )
    into v_ok
    from public.profiles p
   where p.id = auth.uid()
      or (v_active is not null and p.id = v_active);

  if not coalesce(v_ok, false) then
    raise exception using
      errcode = '42501',
      message = 'Only an owner or admin can change who may adjust prices.';
  end if;

  return new;
end;
$$;
