-- =====================================================================
-- Security Follow-up: Lock Down Legacy Tables & Farm Delivery Rates
--
-- 1. Revokes all client access and removes legacy RLS policies on
--    leftover pre-init tables (crops, customers, farmers) if present.
-- 2. Restricts public SELECT on public.farm_delivery_rates to verified
--    farms (or the farm owner / admin), matching public.products.
-- =====================================================================

do $$
declare
  t text;
  pol record;
begin
  foreach t in array array['crops', 'customers', 'farmers'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('alter table public.%I force row level security', t);
      execute format('revoke all on public.%I from public, anon, authenticated', t);

      for pol in
        select policyname
        from pg_policies
        where schemaname = 'public' and tablename = t
      loop
        execute format('drop policy if exists %I on public.%I', pol.policyname, t);
      end loop;
    end if;
  end loop;
end $$;

drop policy if exists "farm_delivery_rates: public read" on public.farm_delivery_rates;
create policy "farm_delivery_rates: public read" on public.farm_delivery_rates
  for select to anon, authenticated
  using (
    (select private.is_farm_verified(farm_id))
    or farm_id = (select public.my_farm_id())
    or public.is_admin()
  );
