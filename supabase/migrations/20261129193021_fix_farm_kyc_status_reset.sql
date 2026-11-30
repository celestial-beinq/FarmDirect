-- =====================================================================
-- Fix farm KYC re-submission status reset & product resume guard
--
-- 1. Previously, protect_farm_kyc() tried to move a farmer's farm status
--    back to 'pending' on KYC edits/resubmission, but protect_farm() saw
--    the farmer's authenticated session and silently reverted new.status
--    back to old.status. Coordinate the internal trigger update with a
--    transaction-local GUC + pg_trigger_depth() > 1 while still blocking
--    direct client status changes.
-- 2. Prevent non-admin farmers from resuming a paused listing to 'live'
--    when their farm is no longer 'verified'.
-- =====================================================================

create or replace function public.protect_farm_kyc()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jwt_role text := nullif(
    coalesce(
      nullif(current_setting('request.jwt.claim.role', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
    ),
    ''
  );
  v_is_privileged boolean :=
    (v_jwt_role = 'service_role')
    or ((select auth.uid()) is null and v_jwt_role is null)
    or public.is_admin();
begin
  new.updated_at := now();

  if not v_is_privileged then
    if tg_op = 'INSERT' then
      new.verification_notes := '';
    else
      new.farm_id := old.farm_id;
      new.verification_notes := old.verification_notes;

      if (
        new.nin is distinct from old.nin
        or new.residential_address is distinct from old.residential_address
        or new.farm_address is distinct from old.farm_address
        or new.address_parts is distinct from old.address_parts
        or new.farm_size is distinct from old.farm_size
        or new.crop_produces is distinct from old.crop_produces
        or new.state_of_origin is distinct from old.state_of_origin
        or new.document_url is distinct from old.document_url
      ) then
        perform set_config('app.farm_kyc_reset', '1', true);
        update public.farms
        set status = 'pending'
        where id = new.farm_id
          and status in ('rejected', 'verified');
        perform set_config('app.farm_kyc_reset', '', true);
      else
        perform set_config('app.farm_kyc_reset', '1', true);
        update public.farms
        set status = 'pending'
        where id = new.farm_id
          and status = 'rejected';
        perform set_config('app.farm_kyc_reset', '', true);
      end if;
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.protect_farm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jwt_role text := nullif(
    coalesce(
      nullif(current_setting('request.jwt.claim.role', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
    ),
    ''
  );
  v_is_privileged boolean :=
    (v_jwt_role = 'service_role')
    or ((select auth.uid()) is null and v_jwt_role is null)
    or public.is_admin();
  v_kyc_reset boolean :=
    pg_trigger_depth() > 1
    and current_setting('app.farm_kyc_reset', true) = '1';
  v_kyc public.farm_kyc;
begin
  if not v_is_privileged then
    new.id := old.id;
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
    if v_kyc_reset and new.status = 'pending' and old.status in ('rejected', 'verified') then
      new.status := 'pending';
    else
      new.status := old.status;
    end if;
  elsif new.status = 'verified' and old.status is distinct from 'verified' and new.owner_id is not null then
    select * into v_kyc from public.farm_kyc where farm_id = new.id;
    if not found
       or v_kyc.nin !~ '^[0-9]{11}$'
       or char_length(trim(v_kyc.residential_address)) < 5
       or char_length(trim(new.location)) < 3
       or char_length(trim(v_kyc.farm_size)) < 2
       or char_length(trim(v_kyc.crop_produces)) < 2 then
      raise exception 'Cannot verify farm: 11-digit NIN and complete verification dossier are compulsory.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.protect_product_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not public.is_admin() then
    new.id := old.id;
    new.farm_id := old.farm_id;
    new.created_at := old.created_at;
    if new.status is distinct from old.status then
      if not (
        (old.status = 'live' and new.status = 'paused') or
        (old.status = 'paused' and new.status = 'live') or
        (old.status = 'rejected' and new.status = 'pending')
      ) then
        raise exception 'Only an admin can change a listing to "%".', new.status;
      end if;
      if new.status = 'live'
         and (select status from public.farms where id = old.farm_id) is distinct from 'verified' then
        raise exception 'Your farm must be verified before a listing can be live.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.protect_farm_kyc() from public, anon, authenticated;
revoke execute on function public.protect_farm() from public, anon, authenticated;
revoke execute on function public.protect_product_update() from public, anon, authenticated;
