-- ─────────────────────────────────────────────────────────────────────────────
-- 00090 — Where a customer came from
--
-- Free text rather than an enum: the till offers a fixed list (walk-in,
-- WhatsApp, Instagram, TikTok, Jiji, Jumia, referral, …; see
-- src/constants/customer-sources.ts) as keys, and "Other" lets the shop type
-- its own channel, which is stored as typed. A new channel never needs a
-- migration. Nullable: existing customers, and anyone added without
-- choosing, simply have no recorded source.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.customers
  add column if not exists acquisition_source text;

comment on column public.customers.acquisition_source is
  'How the customer found the business: a key from customer-sources.ts or free text from "Other".';

create index if not exists customers_org_acquisition_source_idx
  on public.customers (org_id, acquisition_source)
  where acquisition_source is not null;
