-- ─────────────────────────────────────────────────────────────────────────────
-- 00089 — Enforce platform-admin MFA in the database, not only in the app
--
-- THE HOLE THIS CLOSES
--   platform_admin_touch_mfa() stamped platform_admins.last_mfa_at = now()
--   for ANY platform admin, with no proof a second factor was presented. The
--   admin layout trusts last_mfa_at, so someone holding only an admin's
--   password could sign in, call rpc('platform_admin_touch_mfa') straight
--   from the public API, and walk into the admin dashboard — TOTP bypassed.
--   Separately, is_platform_admin() / platform_admin_at_least() never looked
--   at MFA at all, so the same password-only session could call every
--   admin_* RPC and write plans, subscriptions and organisations directly
--   through RLS, never touching the app.
--
-- WHAT CHANGES
--   1. touch_mfa now requires proof: an AAL2 session (a TOTP challenge was
--      just verified) or a recovery code consumed by this admin in the last
--      5 minutes.
--   2. issue_recovery_codes requires AAL2 — otherwise a password-only
--      session could wipe the real admin's recovery codes.
--   3. is_platform_admin() and platform_admin_at_least() now also require
--      MFA verified within the last 4 hours (the app's MFA_FRESHNESS_MS).
--      Every admin RLS policy and admin_* RPC inherits this unchanged.
--   4. The MFA bootstrap functions (touch, consume, issue) switch to
--      is_platform_admin_member(), the old "listed at all" check — they are
--      what MAKES the session fresh, so they can't require it.
--
--   Tenants are unaffected: every policy is "tenant check OR admin check",
--   and only the admin half got stricter.
-- ─────────────────────────────────────────────────────────────────────────────

-- Listed in platform_admins at all, MFA or not. Bootstrap use only.
create or replace function public.is_platform_admin_member()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1 from public.platform_admins where user_id = auth.uid()
  );
$$;

-- MFA verified within the freshness window (keep in step with
-- MFA_FRESHNESS_MS in src/lib/admin/mfa.ts).
create or replace function public.platform_admin_mfa_fresh()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1 from public.platform_admins
    where user_id = auth.uid()
      and last_mfa_at is not null
      and last_mfa_at > now() - interval '4 hours'
  );
$$;

-- The admin read/write gate used by RLS policies and RPCs: listed AND fresh.
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1 from public.platform_admins
    where user_id = auth.uid()
      and last_mfa_at is not null
      and last_mfa_at > now() - interval '4 hours'
  );
$$;

-- Tier gate for admin_* write RPCs and the platform_admins write policy.
create or replace function public.platform_admin_at_least(p_role platform_admin_role)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1 from public.platform_admins
    where user_id = auth.uid()
      and role >= p_role
      and last_mfa_at is not null
      and last_mfa_at > now() - interval '4 hours'
  );
$$;

-- Stamp MFA as fresh — only with proof a second factor was just presented.
create or replace function public.platform_admin_touch_mfa()
returns timestamp with time zone
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_now timestamptz := now();
  v_aal text := coalesce(auth.jwt() ->> 'aal', '');
  v_recovery_used boolean;
begin
  if not public.is_platform_admin_member() then
    raise exception 'platform_admin_touch_mfa: not a platform admin'
      using errcode = 'insufficient_privilege';
  end if;

  -- A recovery code doesn't raise the session to AAL2, so a code consumed
  -- by this admin moments ago counts as the second factor instead.
  select exists (
    select 1 from public.platform_admin_recovery_codes
    where admin_id = auth.uid()
      and used_at > now() - interval '5 minutes'
  ) into v_recovery_used;

  if v_aal <> 'aal2' and not v_recovery_used then
    raise exception 'platform_admin_touch_mfa: verify your authenticator code first'
      using errcode = 'insufficient_privilege';
  end if;

  update public.platform_admins
  set last_mfa_at = v_now
  where user_id = auth.uid();

  return v_now;
end;
$$;

-- Unchanged behaviour; membership check switched to the bootstrap variant.
create or replace function public.platform_admin_consume_recovery_code(p_hash text)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_id uuid;
begin
  if not public.is_platform_admin_member() then
    raise exception 'platform_admin_consume_recovery_code: not a platform admin'
      using errcode = 'insufficient_privilege';
  end if;

  -- Find an unused matching code. FOR UPDATE serialises concurrent
  -- attempts (same code used twice in flight) so the second one returns
  -- false.
  select id into v_id
  from public.platform_admin_recovery_codes
  where admin_id = auth.uid()
    and code_hash = p_hash
    and used_at is null
  for update skip locked
  limit 1;

  if v_id is null then
    return false;
  end if;

  update public.platform_admin_recovery_codes
  set used_at = now()
  where id = v_id;

  return true;
end;
$$;

-- Issuing replaces every existing code, so it needs a verified second factor.
create or replace function public.platform_admin_issue_recovery_codes(p_hashes text[])
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_inserted int;
begin
  if not public.is_platform_admin_member() then
    raise exception 'platform_admin_issue_recovery_codes: not a platform admin'
      using errcode = 'insufficient_privilege';
  end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'platform_admin_issue_recovery_codes: verify your authenticator code first'
      using errcode = 'insufficient_privilege';
  end if;

  -- Wipe any existing codes for this admin and replace. Re-issuing
  -- invalidates the old set — important if the admin suspects an old
  -- printout was lost.
  delete from public.platform_admin_recovery_codes
  where admin_id = auth.uid();

  insert into public.platform_admin_recovery_codes (admin_id, code_hash)
  select auth.uid(), unnest(p_hashes);

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.is_platform_admin_member() from public;
revoke all on function public.platform_admin_mfa_fresh() from public;
grant execute on function public.is_platform_admin_member() to authenticated;
grant execute on function public.platform_admin_mfa_fresh() to authenticated;
