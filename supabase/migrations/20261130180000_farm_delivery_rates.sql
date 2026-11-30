-- =====================================================================
-- Farmer-set delivery prices
--
-- Each farm can set what it charges for delivery in three distance bands.
-- A farm with no row here uses the marketplace defaults in
-- supabase/functions/_shared/pricing.ts (DELIVERY_FEES).
--
--   same_state  buyer in the farm's state
--   same_zone   buyer in the same geopolitical region
--   other_zone  everywhere else (and locations we can't recognise)
--
-- Anyone can read the prices (the basket shows them before sign-in); only the
-- farm's owner can set them. Checkout reads them with the service role.
-- =====================================================================

create table if not exists public.farm_delivery_rates (
  farm_id     uuid primary key references public.farms (id) on delete cascade,
  same_state  integer not null check (same_state between 0 and 100000),
  same_zone   integer not null check (same_zone between 0 and 100000),
  other_zone  integer not null check (other_zone between 0 and 100000),
  updated_at  timestamptz not null default now()
);

alter table public.farm_delivery_rates enable row level security;
alter table public.farm_delivery_rates force row level security;

drop policy if exists "farm_delivery_rates: public read" on public.farm_delivery_rates;
create policy "farm_delivery_rates: public read" on public.farm_delivery_rates
  for select to anon, authenticated
  using (true);

drop policy if exists "farm_delivery_rates: owner insert" on public.farm_delivery_rates;
create policy "farm_delivery_rates: owner insert" on public.farm_delivery_rates
  for insert to authenticated
  with check (farm_id = (select public.my_farm_id()));

drop policy if exists "farm_delivery_rates: owner update" on public.farm_delivery_rates;
create policy "farm_delivery_rates: owner update" on public.farm_delivery_rates
  for update to authenticated
  using (farm_id = (select public.my_farm_id()))
  with check (farm_id = (select public.my_farm_id()));

revoke all on public.farm_delivery_rates from public, anon, authenticated;
grant select on public.farm_delivery_rates to anon, authenticated;
grant insert, update on public.farm_delivery_rates to authenticated;
grant all on public.farm_delivery_rates to service_role;

-- Changes show up live in other open dashboards and baskets.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'farm_delivery_rates'
     ) then
    alter publication supabase_realtime add table public.farm_delivery_rates;
  end if;
end $$;
