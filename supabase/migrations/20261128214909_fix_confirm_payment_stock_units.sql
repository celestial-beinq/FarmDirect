-- =====================================================================
-- Fix confirm_payment crop stock deduction
--
-- Previously confirm_payment subtracted sum(oi.qty) — the number of
-- packs — instead of the base units inside each pack (e.g. "5 bunches",
-- "10kg", "1 basket (≈15kg)"), so stock dropped by 1 per pack instead of
-- the units actually purchased.
--
-- Also ensures public.products and public.pools belong to the
-- supabase_realtime publication so storefront pages receive live updates.
-- =====================================================================

create schema if not exists private;

-- Mirrors supabase/functions/_shared/pricing.ts#unitsFromOption so
-- server-side stock deduction matches checkout validation exactly.
create or replace function private.units_from_option(p_detail text, p_qty integer, p_unit text)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when coalesce(p_qty, 0) <= 0 or coalesce(p_detail, '') = '' then greatest(1, coalesce(p_qty, 0))
    when p_unit = 'kg' and p_detail like '5kg%' then 5 * p_qty
    when p_unit = 'kg' and p_detail like '10kg%' then 10 * p_qty
    when p_unit = 'kg' and p_detail like '25kg%' then 25 * p_qty
    when p_unit = 'kg' and position('1 basket' in p_detail) > 0 then 15 * p_qty
    when p_unit = 'kg' and position('3 baskets' in p_detail) > 0 then 45 * p_qty
    when p_detail ~ '^[0-9]+' then least(1000000, substring(p_detail from '^([0-9]+)')::integer) * p_qty
    else p_qty
  end;
$$;

revoke execute on function private.units_from_option(text, integer, text) from public, anon, authenticated;
grant execute on function private.units_from_option(text, integer, text) to service_role;

create or replace function public.confirm_payment(p_reference text, p_amount_kobo bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
begin
  select * into v_payment from public.payments where reference = p_reference for update;
  if not found then
    raise exception 'Unknown payment reference.';
  end if;
  if v_payment.status = 'success' then
    return 'already_confirmed';
  end if;
  if p_amount_kobo <> v_payment.amount::bigint * 100 then
    update public.payments set status = 'failed' where id = v_payment.id;
    update public.orders set status = 'Cancelled'
    where payment_id = v_payment.id and status = 'Awaiting payment';
    return 'amount_mismatch';
  end if;

  update public.payments set status = 'success', paid_at = now() where id = v_payment.id;

  update public.orders set status = 'Placed'
  where payment_id = v_payment.id and status = 'Awaiting payment';

  update public.products p
  set quantity = greatest(0, p.quantity - s.deducted)
  from (
    select
      oi.product_id,
      sum(private.units_from_option(oi.detail, oi.qty, prod.unit))::integer as deducted
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.products prod on prod.id = oi.product_id
    where o.payment_id = v_payment.id
      and oi.product_id is not null
      and oi.kind = 'crop'
    group by oi.product_id
  ) s
  where p.id = s.product_id;

  update public.pools p
  set raised = p.raised + s.amount, members = p.members + s.shares
  from (
    select oi.pool_id, sum(oi.unit_price * oi.qty)::integer as amount, count(*)::integer as shares
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.payment_id = v_payment.id and oi.pool_id is not null
    group by oi.pool_id
  ) s
  where p.id = s.pool_id;

  update public.pools set status = 'funded'
  where status = 'open' and raised >= target;

  return 'confirmed';
end;
$$;

revoke execute on function public.confirm_payment(text, bigint) from public, anon, authenticated;
grant execute on function public.confirm_payment(text, bigint) to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'products'
    ) then
      alter publication supabase_realtime add table public.products;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pools'
    ) then
      alter publication supabase_realtime add table public.pools;
    end if;
  end if;
end $$;
