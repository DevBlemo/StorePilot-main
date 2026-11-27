-- ─────────────────────────────────────────────────────────────────────────────
-- 00088 — Per-employee permission to change prices at the till
--
-- A role-wide grant ("Apply discounts" on the Cashier role) trusts every
-- cashier at once. Owners want to trust individuals, so the grant also lives
-- on the employee: profiles.can_apply_discounts. The app treats an employee
-- as able to change prices when EITHER their role carries apply_discounts OR
-- this flag is on (lib/auth/permissions.ts canAdjustPrices), and
-- processCheckout refuses a negotiated price from anyone else.
--
-- The profile_update RLS policy lets any member of an org update any profile
-- in it, so without the trigger below a cashier could switch this on for
-- themselves straight through the API. Only an owner/admin — judged on the
-- EFFECTIVE user, i.e. the PIN cashier punched in on a shared till if there
-- is one — may change it.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.profiles
  add column if not exists can_apply_discounts boolean not null default false;

comment on column public.profiles.can_apply_discounts is
  'Owner/admin grant letting this employee set a negotiated price in the POS cart, regardless of role.';

create or replace function public.tg_guard_price_permission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_actor_role text;
  v_actor_org uuid;
begin
  -- Service-role and SQL-editor writes are trusted.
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

  v_actor := coalesce(
    (select s.active_cashier_id
       from public.pos_device_sessions s
      where s.user_id = auth.uid()),
    auth.uid()
  );

  select lower(p.role), p.org_id
    into v_actor_role, v_actor_org
    from public.profiles p
   where p.id = v_actor;

  if v_actor_role is null
     or v_actor_role not in ('owner', 'admin', 'administrator', 'super_admin')
     or v_actor_org is distinct from new.org_id then
    raise exception using
      errcode = '42501',
      message = 'Only an owner or admin can change who may adjust prices.';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_price_permission on public.profiles;
create trigger guard_price_permission
  before insert or update of can_apply_discounts on public.profiles
  for each row execute function public.tg_guard_price_permission();
