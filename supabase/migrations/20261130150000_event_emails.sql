-- =====================================================================
-- Event emails: farmer alerts + new-produce emails for buyers
--
-- Database triggers queue an email job in public.email_outbox when:
--   order_delivered  an order moves to 'Delivered'          → farm owner
--   new_review       a customer posts a review              → farm owner
--   low_stock        stock drops below the farmer's level   → farm owner
--   out_of_stock     stock reaches 0                        → farm owner
--   new_product      a listing goes live for the first time → customers
--
-- The `send-notifications` edge function sends the queued jobs via Brevo
-- and records the outcome. Triggers never block the original change: if
-- queueing fails, a warning is logged and the order/review/stock update
-- still succeeds.
--
-- Check delivery in the SQL editor:
--   select kind, status, recipients, attempts, error, created_at
--   from public.email_outbox order by created_at desc limit 50;
-- =====================================================================

-- 1. Per-user settings (notification choices, low-stock threshold).
--    Same as 20261122000000_profile_settings.sql, which was never applied
--    to the hosted database. Safe to run again.
alter table public.profiles
  add column if not exists settings jsonb not null default '{}'::jsonb;

alter table public.profiles
  drop constraint if exists profiles_settings_shape;

alter table public.profiles
  add constraint profiles_settings_shape check (
    jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 4096
  );

-- 2. The outbox.
create table if not exists public.email_outbox (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('order_delivered', 'new_review', 'low_stock', 'out_of_stock', 'new_product')),
  ref_id      uuid not null,
  data        jsonb not null default '{}'::jsonb,
  status      text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  error       text not null default '' check (char_length(error) <= 1000),
  attempts    integer not null default 0,
  recipients  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_email_outbox_pending
  on public.email_outbox (created_at)
  where status in ('pending', 'sending', 'failed');

-- A delivered order and a newly listed product are each announced once.
create unique index if not exists uq_email_outbox_once
  on public.email_outbox (kind, ref_id)
  where kind in ('order_delivered', 'new_product');

alter table public.email_outbox enable row level security;
alter table public.email_outbox force row level security;

drop policy if exists "email_outbox: admins read" on public.email_outbox;
create policy "email_outbox: admins read" on public.email_outbox
  for select to authenticated
  using (public.is_admin());

revoke all on public.email_outbox from public, anon, authenticated;
grant select on public.email_outbox to authenticated;
grant all on public.email_outbox to service_role;

-- 3. Queue helper used by every trigger: never raises.
create or replace function private.queue_email(p_kind text, p_ref uuid, p_data jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.email_outbox (kind, ref_id, data)
  values (p_kind, p_ref, coalesce(p_data, '{}'::jsonb))
  on conflict do nothing;
exception when others then
  raise warning 'queue_email(%, %) failed: %', p_kind, p_ref, sqlerrm;
end;
$$;

revoke execute on function private.queue_email(text, uuid, jsonb) from public, anon, authenticated;

-- 3a. Order delivered → farmer
create or replace function private.on_order_delivered()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'Delivered' and old.status is distinct from 'Delivered' then
    perform private.queue_email('order_delivered', new.id);
  end if;
  return null;
end;
$$;

drop trigger if exists email_on_order_delivered on public.orders;
create trigger email_on_order_delivered
  after update of status on public.orders
  for each row execute function private.on_order_delivered();

-- 3b. New review → farmer
create or replace function private.on_review_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.queue_email('new_review', new.id);
  return null;
end;
$$;

drop trigger if exists email_on_review_created on public.reviews;
create trigger email_on_review_created
  after insert on public.reviews
  for each row execute function private.on_review_created();

-- 3c. Stock drops below the farmer's low-stock level, or runs out → farmer.
--     Not sent when the farmer lowers their own stock by hand.
create or replace function private.on_product_stock_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_threshold integer := 5;
  v_raw text;
begin
  if new.quantity is null or old.quantity is null or new.quantity >= old.quantity then
    return null;
  end if;

  select f.owner_id into v_owner from public.farms f where f.id = new.farm_id;
  if v_owner is null or v_owner = (select auth.uid()) then
    return null;
  end if;

  select p.settings ->> 'lowStockThreshold' into v_raw from public.profiles p where p.id = v_owner;
  if v_raw ~ '^[0-9]{1,4}$' and v_raw::integer between 1 and 1000 then
    v_threshold := v_raw::integer;
  end if;

  if new.quantity <= 0 and old.quantity > 0 then
    perform private.queue_email('out_of_stock', new.id,
      jsonb_build_object('quantity', new.quantity, 'threshold', v_threshold));
  elsif new.quantity > 0 and new.quantity < v_threshold and old.quantity >= v_threshold then
    perform private.queue_email('low_stock', new.id,
      jsonb_build_object('quantity', new.quantity, 'threshold', v_threshold));
  end if;
  return null;
exception when others then
  raise warning 'stock alert trigger failed for product %: %', new.id, sqlerrm;
  return null;
end;
$$;

drop trigger if exists email_on_product_stock_change on public.products;
create trigger email_on_product_stock_change
  after update of quantity on public.products
  for each row execute function private.on_product_stock_change();

-- 3d. Listing goes live (first time only, enforced by uq_email_outbox_once) → customers
create or replace function private.on_product_live()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'live' and (tg_op = 'INSERT' or old.status is distinct from 'live') then
    perform private.queue_email('new_product', new.id);
  end if;
  return null;
end;
$$;

drop trigger if exists email_on_product_live on public.products;
create trigger email_on_product_live
  after insert or update of status on public.products
  for each row execute function private.on_product_live();

revoke execute on function private.on_order_delivered() from public, anon, authenticated;
revoke execute on function private.on_review_created() from public, anon, authenticated;
revoke execute on function private.on_product_stock_change() from public, anon, authenticated;
revoke execute on function private.on_product_live() from public, anon, authenticated;

-- 4. Atomically claims up to p_limit jobs for sending. Pending jobs, failed
--    jobs under 5 attempts, and stale in-flight jobs are eligible. Jobs older
--    than 3 days are left alone so a long outage doesn't send stale alerts.
create or replace function public.claim_email_jobs(p_limit integer default 20)
returns setof public.email_outbox
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  update public.email_outbox o
     set status = 'sending', attempts = o.attempts + 1, updated_at = now()
   where o.id in (
     select j.id from public.email_outbox j
      where j.created_at > now() - interval '3 days'
        and (
          j.status = 'pending'
          or (j.status = 'failed' and j.attempts < 5)
          or (j.status = 'sending' and j.updated_at < now() - interval '10 minutes')
        )
      order by j.created_at
      limit greatest(1, least(coalesce(p_limit, 20), 50))
      for update skip locked
   )
  returning o.*;
end;
$$;

revoke execute on function public.claim_email_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_email_jobs(integer) to service_role;
